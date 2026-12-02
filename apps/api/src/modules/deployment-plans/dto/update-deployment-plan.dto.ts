import { DeploymentMode } from "@prisma/client";
import { Type } from "class-transformer";
import { ArrayMinSize, IsArray, IsDateString, IsEnum, IsOptional, IsString, IsUUID, MinLength, ValidateNested } from "class-validator";
import { WindowsUpdateMappingDto } from "./create-deployment-plan.dto";

export class UpdateDeploymentPlanDto {
  @IsOptional()
  @IsEnum(DeploymentMode)
  mode?: DeploymentMode;
  @IsOptional()
  @IsString()
  @MinLength(3)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  scheduledAt?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  deviceIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @IsUUID("4", { each: true })
  patchIds?: string[];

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
