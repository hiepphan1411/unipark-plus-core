import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntitySubscriberInterface } from 'typeorm';
import { ReputationEvent } from './reputation-event.entity';
import { ReputationErrorMessage } from '../util/reputation.constants';

export class AppendOnlyViolationError extends Error {
  constructor() {
    super(ReputationErrorMessage.APPEND_ONLY);
    this.name = 'AppendOnlyViolationError';
  }
}

// Chốt chặn tầng ORM: mọi UPDATE/DELETE lên reputation_events đều bị ném lỗi, kể cả Admin
// Tầng DB còn trigger trong migration 1770000000012 để chặn cả SQL thô
@Injectable()
export class ReputationEventAppendOnlySubscriber implements EntitySubscriberInterface<ReputationEvent> {
  constructor(@InjectDataSource() dataSource: DataSource) {
    dataSource.subscribers.push(this);
  }

  listenTo(): typeof ReputationEvent {
    return ReputationEvent;
  }

  beforeUpdate(): void {
    throw new AppendOnlyViolationError();
  }

  beforeRemove(): void {
    throw new AppendOnlyViolationError();
  }

  beforeSoftRemove(): void {
    throw new AppendOnlyViolationError();
  }
}
