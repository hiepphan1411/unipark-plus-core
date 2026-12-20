import { usablePlate } from '../../../common/utils/plate-reading';
import type { PlateRecognitionResult } from '../feature/ai-recognition.service';
import { samePlate } from './plate-normalizer.util';

export interface GateReading {
  buffer: Buffer;
  result: PlateRecognitionResult;
}

interface RetryOptions {
  expected: string[];
  minConfidence: number;
  budgetMs: number;
  capture: (remainingMs: number) => Promise<Buffer | null>;
  recognize: (
    buffer: Buffer,
    remainingMs: number,
  ) => Promise<PlateRecognitionResult>;
}

/** Only retry an uncertain gate scan. Never count duplicate JPEGs as independent votes. */
export async function confirmGatePlate(
  first: GateReading,
  options: RetryOptions,
): Promise<GateReading> {
  const matches = (result: PlateRecognitionResult) =>
    usablePlate(result, options.minConfidence) &&
    options.expected.some((plate) => samePlate(plate, result.plate_text));
  if (matches(first.result) || options.budgetMs <= 0) return first;

  // The first frame did not match. Both remaining frames must independently
  // confirm the same expected plate. Once either fails, quorum is impossible.
  const deadline = Date.now() + options.budgetMs;
  let previous: GateReading | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const timeLeft = deadline - Date.now();
    if (timeLeft <= 0) return first;
    const buffer = await options.capture(timeLeft);
    const remaining = deadline - Date.now();
    if (
      !buffer?.length ||
      remaining <= 0 ||
      buffer.equals(first.buffer) ||
      previous?.buffer.equals(buffer)
    )
      return first;

    const result = await options.recognize(buffer, remaining);
    if (Date.now() >= deadline || !matches(result)) return first;
    if (previous && !samePlate(previous.result.plate_text, result.plate_text)) {
      return first;
    }
    previous = { result, buffer };
  }
  return previous ?? first;
}
