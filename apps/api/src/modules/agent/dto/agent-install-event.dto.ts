import { AgentInstallStatus } from "@prisma/client";
import { IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";

const reportable = [
  AgentInstallStatus.DECLINED, AgentInstallStatus.CANCELLED, AgentInstallStatus.TIMED_OUT,
  AgentInstallStatus.DOWNLOADING, AgentInstallStatus.INSTALLING,
  AgentInstallStatus.INSTALLED, AgentInstallStatus.RESTART_REQUIRED, AgentInstallStatus.FAILED,
] as const;

export class AgentInstallEventDto {
  @IsUUID("4")
  eventId!: string;

  @IsEnum(AgentInstallStatus)
  status!: AgentInstallStatus;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{0,63}$/)
  errorCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  errorSummary?: string;

  static isReportable(status: AgentInstallStatus) {
    return reportable.includes(status as typeof reportable[number]);
  }
}
