import { Module } from "@nestjs/common";
import { AgentController } from "./agent.controller";
import { AgentService } from "./agent.service";
import { AgentTokenGuard } from "./agent-token.guard";
import { AgentInstallService } from "./agent-install.service";
import { PrismaModule } from "../../prisma/prisma.module";
import { AgentEnrollmentController } from "./agent-enrollment.controller";
import { AgentEnrollmentService } from "./agent-enrollment.service";

@Module({
  imports: [PrismaModule],
  controllers: [AgentController, AgentEnrollmentController],
  providers: [AgentService, AgentInstallService, AgentTokenGuard, AgentEnrollmentService],
})
export class AgentModule {}
