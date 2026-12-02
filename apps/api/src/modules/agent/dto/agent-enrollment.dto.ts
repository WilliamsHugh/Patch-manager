import type { AgentEnrollmentSubmission } from "@patch-management/shared";
import { Transform, Type } from "class-transformer";
import { IsInt, IsIP, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from "class-validator";

const printable = /^[^\p{C}]+$/u;
const trim = ({ value }: { value: unknown }) => typeof value === "string" ? value.trim() : value;

export class CreateAgentEnrollmentBatchDto {
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  @Matches(printable)
  name!: string;
}

export class AgentEnrollmentQueryDto {
  @IsOptional()
  @IsUUID("4")
  batchId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page = 1;
}

export class SubmitAgentEnrollmentDto implements AgentEnrollmentSubmission {
  @IsUUID("4")
  installationId!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 253)
  @Matches(/^[^\s\p{C}]+$/u)
  hostname!: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  @Matches(printable)
  manufacturer?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  @Matches(printable)
  model?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  @Matches(printable)
  serialNumber?: string;

  @IsOptional()
  @Transform(trim)
  @IsIP("4")
  ipAddress?: string;

  @Transform(trim)
  @IsString()
  @Length(1, 120)
  @Matches(printable)
  operatingSystem!: string;

  @Transform(trim)
  @IsString()
  @Length(1, 50)
  @Matches(printable)
  agentVersion!: string;
}

export class ApproveAgentEnrollmentDto {
  @IsOptional()
  @IsUUID("4")
  existingDeviceId?: string;
}
