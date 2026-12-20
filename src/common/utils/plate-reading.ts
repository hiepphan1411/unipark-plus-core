export interface PlateReading {
  success: boolean;
  plate_text: string | null;
  confidence: number | null;
  validation?: {
    format_valid: boolean;
    requires_retry: boolean;
    reason: string | null;
  };
}

export function usablePlate(
  result: PlateReading | null,
  minConfidence: number,
): result is PlateReading & { plate_text: string; confidence: number } {
  if (
    !result?.success ||
    !result.plate_text ||
    result.confidence == null ||
    !Number.isFinite(result.confidence) ||
    result.confidence < minConfidence ||
    result.confidence > 1
  ) {
    return false;
  }
  // Older AI services return success for a single row. Keep decimal positions
  // until after validation so that a missing leading digit remains visible.
  if (result.validation) {
    return result.validation.format_valid && !result.validation.requires_retry;
  }
  const text = result.plate_text.toUpperCase().replace(/[\s-]/g, '');
  return /^\d{2}[A-Z][A-Z0-9]?(?:\d{4}|\d{3}\.?\d{2})$/.test(text);
}
