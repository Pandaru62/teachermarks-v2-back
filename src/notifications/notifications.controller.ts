import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseIntPipe,
  Req,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { UpdateNotificationDto } from './dto/update-notification.dto';
import { Roles } from '../decorators/roles.decorator';
import type { IRequestWithUser } from '../auth/types';

@Controller('notifications')
@Roles('ADMIN')
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get('mine')
  @Roles('TEACHER', 'STUDENT')
  inbox(@Req() r: IRequestWithUser) {
    return this.service.inbox(r.user.sub);
  }

  @Patch(':id/read')
  @Roles('TEACHER', 'STUDENT')
  read(@Req() r: IRequestWithUser, @Param('id', ParseIntPipe) id: number) {
    return this.service.read(r.user.sub, id);
  }

  @Post()
  create(@Body() body: CreateNotificationDto) {
    return this.service.create(body);
  }

  @Post('publish')
  createAndPublish(@Body() body: CreateNotificationDto) {
    return this.service.create(body, true);
  }

  @Post(':id/publish')
  publish(@Param('id', ParseIntPipe) id: number) {
    return this.service.publish(id);
  }

  @Get()
  findAll() {
    return this.service.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateNotificationDto,
  ) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
