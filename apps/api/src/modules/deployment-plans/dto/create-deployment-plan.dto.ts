import { DeploymentMode } from "@prisma/client";
import { Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateNested } from "class-validator";

export class WindowsUpdateMappingDto {
  @IsUUID("4")
  deviceId!: string;

  @IsUUID("4")
  patchId!: string;

  @IsString()
  @MaxLength(100)
  updateId!: string;
}

export class CreateDeploymentPlanDto {
  @IsOptional()
  @IsEnum(DeploymentMode)
  mode?: DeploymentMode;
  @IsString()
  @MinLength(3)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  deviceIds: string[];

  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  patchIds: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => WindowsUpdateMappingDto)
  windowsUpdateMappings?: WindowsUpdateMappingDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  forceFailureTaskIds?: string[];
}
