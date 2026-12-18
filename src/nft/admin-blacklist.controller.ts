import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AdminGuard } from '../common/guards/admin.guard';
import { BlacklistService } from '../blacklist.service';

class BlacklistClipDto {
  reason!: string;
  /** Admin address performing the action (for audit/event payload). */
  adminAddress?: string;
}

@ApiTags('Admin', 'NFTs')
@Controller('admin/nfts/blacklist')
export class AdminBlacklistController {
  constructor(private readonly blacklistService: BlacklistService) {}

  @UseGuards(AdminGuard)
  @Post(':clipId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Blacklist a clip ID (admin-only)',
    description:
      'Blacklists a clip to prevent future minting (e.g. copyright/abuse). Emits a Blacklist event.',
  })
  @ApiHeader({ name: 'x-admin-secret', required: true, description: 'Must match ADMIN_SECRET' })
  @ApiParam({ name: 'clipId', description: 'Clip ID to blacklist' })
  @ApiOkResponse({ description: 'Clip blacklisted' })
  @ApiForbiddenResponse({ description: 'Missing or invalid admin secret' })
  blacklistClip(@Param('clipId') clipId: string, @Body() body: BlacklistClipDto) {
    const admin = body?.adminAddress || 'admin';
    // Ensure the admin is registered for service-level admin checks.
    if (!this.blacklistService.isAdmin(admin)) {
      this.blacklistService.addAdmin(admin);
    }
    const entry = this.blacklistService.blacklistClip(clipId, body?.reason ?? 'unspecified', admin);
    return { message: `Clip ${clipId} blacklisted successfully`, entry };
  }

  @UseGuards(AdminGuard)
  @Get()
  @ApiOperation({ summary: 'List blacklisted clips (admin-only)' })
  @ApiHeader({ name: 'x-admin-secret', required: true, description: 'Must match ADMIN_SECRET' })
  @ApiOkResponse({ description: 'Blacklist entries' })
  getBlacklist() {
    const entries = this.blacklistService.getAllBlacklisted();
    return { count: entries.length, blacklisted: entries };
  }
}
