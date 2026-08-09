import { Injectable } from '@nestjs/common';
import { REPUTATION_MODULE_NAME } from '../util/reputation.constants';

@Injectable()
export class ReputationService {
  ping(): { status: string; module: string } {
    return { status: 'ok', module: REPUTATION_MODULE_NAME };
  }

  // TODO: implement append-only reputation ledger writes and score aggregation
}
