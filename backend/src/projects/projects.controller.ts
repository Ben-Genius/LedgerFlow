import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  CurrentTenant,
  RequirePermissions,
  type TenantRequestContext,
} from '../tenancy/tenant.decorators.js';
import {
  type CreateProjectInput,
  createProjectSchema,
  type ListProjectsQuery,
  listProjectsQuerySchema,
  type ProjectReportQuery,
  projectReportQuerySchema,
  ProjectsService,
  type UpdateProjectInput,
  updateProjectSchema,
} from './projects.service.js';

const id = z.uuid('Not a valid id');

/** Projects of one company and their profit and loss. */
@Controller('legal-entities/:entityId/projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  @RequirePermissions('projects.view')
  list(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Query({ schema: listProjectsQuerySchema }) query: ListProjectsQuery,
  ) {
    return this.projects.list(tenant, entityId, query);
  }

  @Get(':projectId')
  @RequirePermissions('projects.view')
  get(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('projectId', { schema: id }) projectId: string,
  ) {
    return this.projects.get(tenant, entityId, projectId);
  }

  @Get(':projectId/profit-and-loss')
  @RequirePermissions('projects.view')
  profitAndLoss(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('projectId', { schema: id }) projectId: string,
    @Query({ schema: projectReportQuerySchema }) query: ProjectReportQuery,
  ) {
    return this.projects.profitAndLoss(tenant, entityId, projectId, query);
  }

  @Post()
  @RequirePermissions('projects.manage')
  create(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Body({ schema: createProjectSchema }) body: CreateProjectInput,
  ) {
    return this.projects.create(tenant, entityId, body);
  }

  @Patch(':projectId')
  @RequirePermissions('projects.manage')
  update(
    @CurrentTenant() tenant: TenantRequestContext,
    @Param('entityId', { schema: id }) entityId: string,
    @Param('projectId', { schema: id }) projectId: string,
    @Body({ schema: updateProjectSchema }) body: UpdateProjectInput,
  ) {
    return this.projects.update(tenant, entityId, projectId, body);
  }
}
