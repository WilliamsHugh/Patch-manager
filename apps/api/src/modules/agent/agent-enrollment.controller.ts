import { Body, Controller, Get, Header, Headers, Param, ParseUUIDPipe, Post, Query } from "@nestjs/common";
import { Role } from "@prisma/client";
import { AuditAction } from "../../common/decorators/audit-action.decorator";
import { Public } from "../../common/decorators/public.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { AgentEnrollmentService } from "./agent-enrollment.service";
import {
  AgentEnrollmentQueryDto, ApproveAgentEnrollmentDto, CreateAgentEnrollmentBatchDto, SubmitAgentEnrollmentDto,
} from "./dto/agent-enrollment.dto";

const uuid = new ParseUUIDPipe({ version: "4" });

@Controller("agent/enrollment")
export class AgentEnrollmentController {
  constructor(private readonly enrollment: AgentEnrollmentService) {}

  @Roles(Role.ADMIN)
  @AuditAction("AGENT_ENROLLMENT_BATCH_CREATED", "AgentEnrollmentBatch")
  @Header("Cache-Control", "no-store")
  @Post("batches")
  createBatch(@Body() dto: CreateAgentEnrollmentBatchDto) {
    return this.enrollment.createBatch(dto.name);
  }

  @Roles(Role.ADMIN)
  @Get("batches")
  listBatches() {
    return this.enrollment.listBatches();
  }

  @Roles(Role.ADMIN)
  @Get("requests")
  listPending(@Query() query: AgentEnrollmentQueryDto) {
    return this.enrollment.listPending(query);
  }

  @Public()
  @Header("Cache-Control", "no-store")
  @Post("requests")
  submit(
    @Body() dto: SubmitAgentEnrollmentDto,
    @Headers("x-enrollment-code") code?: string,
    @Headers("x-agent-token") token?: string,
  ) {
    return this.enrollment.submit(dto, code, token);
  }

  @Public()
  @Header("Cache-Control", "no-store")
  @Get("requests/:id")
  status(@Param("id", uuid) id: string, @Headers("x-agent-token") token?: string) {
    return this.enrollment.status(id, token);
  }

  @Roles(Role.ADMIN)
  @AuditAction("AGENT_ENROLLMENT_APPROVED", "AgentEnrollmentRequest")
  @Post("requests/:id/approve")
  approve(@Param("id", uuid) id: string, @Body() dto: ApproveAgentEnrollmentDto) {
    return this.enrollment.approve(id.toLowerCase(), dto?.existingDeviceId?.toLowerCase());
  }

  @Roles(Role.ADMIN)
  @AuditAction("AGENT_ENROLLMENT_REJECTED", "AgentEnrollmentRequest")
  @Post("requests/:id/reject")
  reject(@Param("id", uuid) id: string) {
    return this.enrollment.reject(id.toLowerCase());
  }
}
