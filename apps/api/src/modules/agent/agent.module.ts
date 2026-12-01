import { Module } from "@nestjs/common";
import { AgentController } from "./agent.controller";
import { AgentService } from "./agent.service";
import { AgentTokenGuard } from "./agent-token.guard";
import { PrismaModule } from "../../prisma/prisma.module";
import { AgentEnrollmentController } from "./agent-enrollment.controller";
import { AgentEnrollmentService } from "./agent-enrollment.service";

@Module({
  imports: [PrismaModule],
  controllers: [AgentController, AgentEnrollmentController],
  providers: [AgentService, AgentTokenGuard, AgentEnrollmentService],
})
export class AgentModule {}
