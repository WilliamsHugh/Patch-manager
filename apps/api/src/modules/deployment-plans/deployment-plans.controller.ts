import { Body, Controller, Delete, Get, Param, Patch, Post } from "@nestjs/common";
import { Role } from "@prisma/client";
import { AuditAction } from "../../common/decorators/audit-action.decorator";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { DeploymentPlansService } from "./deployment-plans.service";
import { CreateDeploymentPlanDto } from "./dto/create-deployment-plan.dto";
import { ReviewDeploymentPlanDto } from "./dto/review-deployment-plan.dto";
import { UpdateDeploymentPlanDto } from "./dto/update-deployment-plan.dto";

@Controller("deployment-plans")
export class DeploymentPlansController {
  constructor(private service: DeploymentPlansService) {}

  @Roles(Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.SECURITY_ANALYST)
  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.SECURITY_ANALYST)
  @Get(":id")
  findOne(@Param("id") id: string) {
    return this.service.findOne(id);
  }

  @Roles(Role.ADMIN, Role.MANAGER, Role.IT_HELPDESK, Role.SECURITY_ANALYST)
  @Get(":id/tasks")
  findTasks(@Param("id") id: string) {
    return this.service.findTasks(id);
  }

  @Roles(Role.ADMIN)
  @AuditAction("PLAN_CREATED", "DeploymentPlan")
  @Post()
  create(@Body() dto: CreateDeploymentPlanDto, @CurrentUser() user: { id: string }) {
    return this.service.create(dto, user.id);
  }

  @Roles(Role.ADMIN)
  @AuditAction("PLAN_UPDATED", "DeploymentPlan")
  @Patch(":id")
  update(@Param("id") id: string, @Body() dto: UpdateDeploymentPlanDto, @CurrentUser() user: { id: string }) {
    return this.service.update(id, dto, user.id);
  }

  @Roles(Role.ADMIN)
  @AuditAction("PLAN_DELETED", "DeploymentPlan")
  @Delete(":id")
  remove(@Param("id") id: string, @CurrentUser() user: { id: string }) {
    return this.service.remove(id, user.id);
  }

  @Roles(Role.ADMIN)
  @AuditAction("PLAN_SUBMITTED", "DeploymentPlan")
  @Post(":id/submit")
  submit(@Param("id") id: string, @CurrentUser() user: { id: string }) {
    return this.service.submit(id, user.id);
  }

  @Roles(Role.MANAGER)
  @AuditAction("PLAN_REVIEWED", "DeploymentPlan")
  @Patch(":id/review")
  review(@Param("id") id: string, @Body() dto: ReviewDeploymentPlanDto, @CurrentUser() user: { id: string }) {
    return this.service.review(id, dto, user.id);
  }

  @Roles(Role.IT_HELPDESK)
  @AuditAction("PLAN_DEPLOYED", "DeploymentPlan")
  @Post(":id/deploy")
  deploy(@Param("id") id: string, @CurrentUser() user: { id: string }) {
    return this.service.deploy(id, user.id);
  }

  @Roles(Role.IT_HELPDESK)
  @AuditAction("PLAN_INSTALL_RETRIED", "DeploymentPlan")
  @Post(":id/retry")
  retryCancelledInstall(@Param("id") id: string, @CurrentUser() user: { id: string }) {
    return this.service.retryCancelledInstall(id, user.id);
  }
}
