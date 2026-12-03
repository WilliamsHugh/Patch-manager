import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import {
  AGENT_TOKEN_PATTERN, ENROLLMENT_CODE_PATTERN,
  type AgentEnrollmentBatchInfo, type AgentEnrollmentQueue, type AgentEnrollmentState,
  type CreatedAgentEnrollmentBatch, type PendingAgentEnrollment,
} from "@patch-management/shared";
import { AgentEnrollmentStatus, Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../../prisma/prisma.service";
import { hashAgentSecret, replaceAgentCredential } from "./agent-credential";
import { AgentEnrollmentQueryDto, SubmitAgentEnrollmentDto } from "./dto/agent-enrollment.dto";

const PAGE_SIZE = 25;
const BATCH_LIFETIME_MS = 24 * 60 * 60 * 1000;
const batchFields = { id: true, name: true, createdAt: true, expiresAt: true } as const;

@Injectable()
export class AgentEnrollmentService {
  constructor(private readonly prisma: PrismaService) {}

  async createBatch(name: string): Promise<CreatedAgentEnrollmentBatch> {
    const code = `pme_${randomBytes(32).toString("base64url")}`;
    const batch = await this.prisma.agentEnrollmentBatch.create({
      data: { name, codeHash: hashAgentSecret(code), expiresAt: new Date(Date.now() + BATCH_LIFETIME_MS) },
      select: batchFields,
    });
    return { ...serializeBatch(batch), code };
  }

  async listBatches(): Promise<AgentEnrollmentBatchInfo[]> {
    const batches = await this.prisma.agentEnrollmentBatch.findMany({
      select: batchFields,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return batches.map(serializeBatch);
  }

  async listPending({ batchId, page }: AgentEnrollmentQueryDto): Promise<AgentEnrollmentQueue> {
    const where = { status: AgentEnrollmentStatus.PENDING, ...(batchId ? { batchId } : {}) };
    const [summary, requests] = await this.prisma.$transaction([
      this.prisma.agentEnrollmentRequest.aggregate({ where, _count: true, _sum: { submissionCount: true } }),
      this.prisma.agentEnrollmentRequest.findMany({
        where,
        select: {
          installationId: true, hostname: true, manufacturer: true, model: true, serialNumber: true, ipAddress: true,
          operatingSystem: true, agentVersion: true, lastReceivedAt: true, submissionCount: true,
          batch: { select: { id: true, name: true } },
        },
        orderBy: [{ firstReceivedAt: "asc" }, { installationId: "asc" }],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    const names = [...new Set(requests.map((request) => request.hostname.toLowerCase()))];
    const devices = await matchInventoryHostnames(this.prisma, names);

    return {
      requests: requests.map((request) => {
        const matches = devices.filter((device) => device.hostname.toLowerCase() === request.hostname.toLowerCase());
        const hostnameMatch: PendingAgentEnrollment["hostnameMatch"] = matches.length > 1 ? "AMBIGUOUS" : matches[0] ?? null;
        return { ...request, lastReceivedAt: request.lastReceivedAt.toISOString(), hostnameMatch };
      }),
      pendingCount: summary._count,
      pendingSubmissionCount: summary._sum.submissionCount ?? 0,
      pageSize: PAGE_SIZE,
    };
  }

  async submit(dto: SubmitAgentEnrollmentDto, code: string | undefined, tokenHeader: string | undefined): Promise<AgentEnrollmentState> {
    const token = requireEnrollmentToken(tokenHeader);
    const tokenHash = hashAgentSecret(token);
    const installationId = dto.installationId.toLowerCase();
    const existing = await this.prisma.agentEnrollmentRequest.findUnique({
      where: { installationId },
      select: { tokenHash: true },
    });
    if (!existing) {
      if (typeof code !== "string" || !ENROLLMENT_CODE_PATTERN.test(code)) throw invalidBatch();
      const batch = await this.prisma.agentEnrollmentBatch.findUnique({
        where: { codeHash: hashAgentSecret(code), expiresAt: { gt: new Date() } },
        select: { id: true },
      });
      if (!batch) throw invalidBatch();
      const created = await this.prisma.agentEnrollmentRequest.createMany({
        data: {
          installationId, tokenHash, tokenHint: token.slice(-6), batchId: batch.id,
          hostname: dto.hostname, manufacturer: dto.manufacturer, model: dto.model,
          serialNumber: dto.serialNumber, ipAddress: dto.ipAddress,
          operatingSystem: dto.operatingSystem, agentVersion: dto.agentVersion,
        },
        skipDuplicates: true,
      });
      if (created.count === 1) return { status: "PENDING" };
    }
    // Only the original installation can retry. IP may change while the hardware snapshot stays fixed.
    await this.prisma.$executeRaw`
      UPDATE "AgentEnrollmentRequest"
      SET "submissionCount" = "submissionCount" + 1,
          "lastReceivedAt" = GREATEST("lastReceivedAt", CURRENT_TIMESTAMP),
          "ipAddress" = COALESCE(${dto.ipAddress ?? null}, "ipAddress")
      WHERE "installationId" = ${installationId} AND "tokenHash" = ${tokenHash} AND "status" = 'PENDING'
    `;
    const state = await this.readStatus(installationId, tokenHash);
    if (state.status === "APPROVED" && dto.ipAddress) {
      await this.prisma.device.updateMany({
        where: { id: state.deviceId, ipAddress: null, agentCredentials: { some: { tokenHash, revokedAt: null } } },
        data: { ipAddress: dto.ipAddress },
      });
    }
    return state;
  }

  status(installationId: string, token: string | undefined) {
    return this.readStatus(installationId.toLowerCase(), hashAgentSecret(requireEnrollmentToken(token)));
  }

  async approve(installationId: string, existingDeviceId?: string) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.agentEnrollmentRequest.updateMany({
          where: { installationId, status: AgentEnrollmentStatus.PENDING },
          data: { status: AgentEnrollmentStatus.APPROVED, decidedAt: new Date() },
        });
        const request = await tx.agentEnrollmentRequest.findUnique({ where: { installationId } });
        if (!request) throw new NotFoundException("Enrollment request not found");
        if (claimed.count === 0) {
          if (request.status === AgentEnrollmentStatus.APPROVED && request.deviceId &&
              (!existingDeviceId || existingDeviceId === request.deviceId)) {
            return { id: installationId, deviceId: request.deviceId };
          }
          throw new ConflictException("This enrollment request was already reviewed.");
        }

        const hostname = request.hostname.toLowerCase();
        const matches = await matchInventoryHostnames(tx, [hostname]);
        if (matches.length > 1) throw new ConflictException("Resolve the duplicate hostnames in Device inventory first.");
        const match = matches[0];
        if (match?.id !== existingDeviceId) {
          throw new ConflictException("The hostname match changed. Refresh the queue and confirm any link.");
        }
        const device = match ?? await tx.device.create({
          data: { hostname, operatingSystem: request.operatingSystem, ipAddress: request.ipAddress },
          select: { id: true },
        });
        await replaceAgentCredential(tx, device.id, {
          tokenHash: request.tokenHash,
          tokenHint: request.tokenHint,
        }, request.hostname);
        if (match && request.ipAddress) {
          await tx.device.updateMany({
            where: { id: device.id, ipAddress: null },
            data: { ipAddress: request.ipAddress },
          });
        }
        await tx.agentEnrollmentRequest.update({
          where: { installationId },
          data: { deviceId: device.id },
        });
        return { id: installationId, deviceId: device.id };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("A device or agent credential already exists. Refresh the enrollment queue.");
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        throw new ConflictException("Another device change is in progress. Refresh the queue and retry.");
      }
      throw error;
    }
  }

  async reject(installationId: string) {
    const rejected = await this.prisma.agentEnrollmentRequest.updateMany({
      where: { installationId, status: AgentEnrollmentStatus.PENDING },
      data: { status: AgentEnrollmentStatus.REJECTED, decidedAt: new Date() },
    });
    if (rejected.count === 1) return { id: installationId };

    const request = await this.prisma.agentEnrollmentRequest.findUnique({
      where: { installationId }, select: { status: true },
    });
    if (!request) throw new NotFoundException("Enrollment request not found");
    if (request.status !== AgentEnrollmentStatus.REJECTED) {
      throw new ConflictException("This enrollment request was already approved.");
    }
    return { id: installationId };
  }

  private async readStatus(installationId: string, tokenHash: string): Promise<AgentEnrollmentState> {
    const request = await this.prisma.agentEnrollmentRequest.findUnique({
      where: { installationId, tokenHash },
      select: { status: true, deviceId: true },
    });
    if (!request) throw new UnauthorizedException("Invalid enrollment identity");
    if (request.status !== AgentEnrollmentStatus.APPROVED) return { status: request.status };
    if (!request.deviceId) return { status: "INACTIVE" };

    const active = await this.prisma.agentCredential.findUnique({
      where: { tokenHash, deviceId: request.deviceId, revokedAt: null },
      select: { id: true },
    });
    return active ? { status: "APPROVED", deviceId: request.deviceId } : { status: "INACTIVE" };
  }
}

function serializeBatch(batch: Omit<AgentEnrollmentBatchInfo, "createdAt" | "expiresAt"> & { createdAt: Date; expiresAt: Date }) {
  return { ...batch, createdAt: batch.createdAt.toISOString(), expiresAt: batch.expiresAt.toISOString() };
}

function invalidBatch() {
  return new UnauthorizedException("Enrollment code is missing, invalid, or expired");
}

function requireEnrollmentToken(token: string | undefined) {
  if (typeof token !== "string" || !AGENT_TOKEN_PATTERN.test(token)) {
    throw new UnauthorizedException("Invalid enrollment identity");
  }
  return token;
}

async function matchInventoryHostnames(db: Prisma.TransactionClient, hostnames: string[]) {
  if (hostnames.length === 0) return [];
  return db.$queryRaw<{ id: string; hostname: string }[]>`
    SELECT "id", "hostname" FROM "Device" WHERE LOWER("hostname") IN (${Prisma.join(hostnames)})
  `;
}
