import { PatchSeverity } from "@prisma/client";
import { IsEnum, IsIn, IsString, MaxLength, MinLength } from "class-validator";

export class SecurityReviewDto {
  @IsEnum(PatchSeverity)
  severity!: PatchSeverity;

  @IsString() @MinLength(10) @MaxLength(4000)
  securityNote!: string;

  @IsIn(["DEPLOY", "SKIP"])
  securityDecision!: "DEPLOY" | "SKIP";
}
