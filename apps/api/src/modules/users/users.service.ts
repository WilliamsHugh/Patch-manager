import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import * as bcrypt from "bcryptjs";
import { PrismaService } from "../../prisma/prisma.service";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { deviceConnectionStatus } from "../devices/device-connection-status";

const safeUserSelect = {
  id: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findMe(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...safeUserSelect,
        devices: { include: { agentStatus: { select: { isConnected: true, lastHeartbeatAt: true } } } },
      },
    });
    if (!user) throw new NotFoundException("User account not found");
    return {
      ...user,
      devices: user.devices.map(({ agentStatus, ...device }) => ({
        ...device,
        status: deviceConnectionStatus(agentStatus),
      })),
    };
  }

  findAll() {
    return this.prisma.user.findMany({
      select: { ...safeUserSelect, _count: { select: { devices: true } } },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    });
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { ...safeUserSelect, _count: { select: { devices: true } } },
    });
    if (!user) throw new NotFoundException("User account not found");
    return user;
  }

  async create(dto: CreateUserDto) {
    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();
    if (!name) throw new BadRequestException("Account name cannot be empty");
    try {
      return await this.prisma.user.create({
        data: { email, name, role: dto.role, passwordHash: await bcrypt.hash(dto.password, 10) },
        select: safeUserSelect,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async update(id: string, dto: UpdateUserDto, actorId: string) {
    if (id === actorId && (dto.role !== undefined || dto.isActive === false)) {
      throw new BadRequestException("You cannot change your own role or deactivate your own account");
    }
    const name = dto.name?.trim();
    if (dto.name !== undefined && !name) throw new BadRequestException("Account name cannot be empty");
    if (Object.keys(dto).length === 0) throw new BadRequestException("No fields were provided for update");
    try {
      return await this.prisma.user.update({
        where: { id },
        data: {
          name,
          role: dto.role,
          isActive: dto.isActive,
          ...(dto.password ? { passwordHash: await bcrypt.hash(dto.password, 10) } : {}),
          ...(dto.password || dto.role !== undefined || dto.isActive === false
            ? { refreshTokenHash: null, refreshTokenExpiresAt: null }
            : {}),
        },
        select: safeUserSelect,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  async deactivate(id: string, actorId: string) {
    if (id === actorId) throw new BadRequestException("You cannot deactivate your own account");
    try {
      return await this.prisma.user.update({
        where: { id },
        data: { isActive: false, refreshTokenHash: null, refreshTokenExpiresAt: null },
        select: safeUserSelect,
      });
    } catch (error) {
      this.handlePrismaError(error);
    }
  }

  private handlePrismaError(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new ConflictException("Email address is already in use");
      if (error.code === "P2025") throw new NotFoundException("User account not found");
    }
    throw error;
  }
}
