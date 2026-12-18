import {
  Controller,
  Get,
  Req,
  Res,
  Next,
  Post,
  Body,
  BadRequestException,
} from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { Auth } from '../auth/decorators/auth.decorator';
import { Admin } from '../auth/decorators/admin.decorator';
import { QueueDashboardService } from './queue-dashboard.service';
import { QueueCollectorService } from '../metrics/queue-collector.service';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiExcludeEndpoint,
  ApiOkResponse,
} from '@nestjs/swagger';
import { HttpCode, HttpStatus } from '@nestjs/common';
import { JobFailureNotifierService } from './job-failure-notifier.service';
import { AlertTestResponseDto } from './dto/alert-test-response.dto';

@ApiTags('queues')
@ApiBearerAuth('access-token')
@ApiUnauthorizedResponse({ description: 'Unauthorized' })
@ApiForbiddenResponse({ description: 'Forbidden — admin access required' })
@ApiInternalServerErrorResponse({ description: 'Internal server error' })
@Controller('admin/queues')
@Auth()
@Admin()
export class QueueDashboardController {
  constructor(
    private readonly queueDashboardService: QueueDashboardService,
    private readonly queueCollectorService: QueueCollectorService,
    private readonly jobFailureNotifier: JobFailureNotifierService,
  ) {}

  @Get('*')
  @ApiExcludeEndpoint()
  dashboard(
    @Req() req: Request,
    @Res() res: Response,
    @Next() next: NextFunction,
  ) {
    const router = this.queueDashboardService.getRouter();
    return router(req, res, next);
  }

  @Post('alerts/test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a test failed-job alert',
    description:
      'Admin only. Sends a clearly-marked test alert through the configured admin email and Slack webhook so the ' +
      'configuration can be verified. The alert contains no job data and nothing is enqueued, so it cannot trigger ' +
      'further alerts. The response reports only a per-channel outcome (`sent` / `skipped` / `failed`); webhook URLs, ' +
      'recipients and error details are never returned.',
  })
  @ApiOkResponse({ type: AlertTestResponseDto })
  async sendTestAlert(): Promise<AlertTestResponseDto> {
    return this.jobFailureNotifier.sendTestAlert();
  }

  @Post('pause')
  @ApiOperation({
    summary: 'Pause queue processing',
    description: 'Pause a specific queue or all queues. Admin only.',
  })
  @ApiForbiddenResponse({
    description: 'Forbidden — This endpoint is admin-only. ' +
      'Current user does not have the admin role. ' +
      'If you believe you should have admin access, contact support.',
  })
  async pause(@Body() body: { queue?: string }) {
    if (body.queue) {
      try {
        await this.queueDashboardService.pauseQueue(body.queue);
        return { message: `Queue ${body.queue} paused successfully` };
      } catch (error) {
        throw new BadRequestException(error.message);
      }
    } else {
      await this.queueDashboardService.pauseAllQueues();
      return { message: 'All queues paused successfully' };
    }
  }

  @Post('resume')
  @ApiOperation({
    summary: 'Resume queue processing',
    description: 'Resume a specific queue or all queues. Admin only.',
  })
  @ApiForbiddenResponse({
    description: 'Forbidden — This endpoint is admin-only. ' +
      'Current user does not have the admin role. ' +
      'If you believe you should have admin access, contact support.',
  })
  async resume(@Body() body: { queue?: string }) {
    if (body.queue) {
      try {
        await this.queueDashboardService.resumeQueue(body.queue);
        return { message: `Queue ${body.queue} resumed successfully` };
      } catch (error) {
        throw new BadRequestException(error.message);
      }
    } else {
      await this.queueDashboardService.resumeAllQueues();
      return { message: 'All queues resumed successfully' };
    }
  }
}
