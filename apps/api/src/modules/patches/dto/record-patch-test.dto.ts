import { PatchTestResult } from "@prisma/client";
import { IsIn, IsString, MaxLength, MinLength } from "class-validator";

export class RecordPatchTestDto {
  @IsIn([PatchTestResult.PASSED, PatchTestResult.FAILED])
  result!: "PASSED" | "FAILED";

  @IsString() @MinLength(4) @MaxLength(300)
  environment!: string;

  @IsString() @MinLength(10) @MaxLength(4000)
  testNote!: string;
}
