import { Module } from "@nestjs/common";
import { AgentController } from "./agent.controller";
import { AgentService } from "./agent.service";
import { AgentTokenGuard } from "./agent-token.guard";
import { AgentInstallService } from "./agent-install.service";
import { PrismaModule } from "../../prisma/prisma.module";

@Module({
  imports: [PrismaModule],
  controllers: [AgentController],
  providers: [AgentService, AgentInstallService, AgentTokenGuard],
})
export class AgentModule {}
