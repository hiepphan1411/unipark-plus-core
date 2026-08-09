import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GuestController } from './feature/guest.controller';
import { GuestService } from './feature/guest.service';
import { GuestVisit } from './data-access/guest-visit.entity';
import { GuestRepository } from './data-access/guest.repository';

@Module({
  imports: [TypeOrmModule.forFeature([GuestVisit])],
  controllers: [GuestController],
  providers: [GuestService, GuestRepository],
  exports: [GuestService],
})
export class GuestModule {}
