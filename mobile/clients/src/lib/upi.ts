/**
 * Whether to show the coach's UPI ID and Pay with UPI. Never on iOS: App
 * Store guideline 3.1.3(d) allows outside payment only for one-to-one
 * real-time services, and coaching here is neither.
 */
export function canShowUpi(platform: string, upiId: string | null | undefined): upiId is string {
  return platform !== 'ios' && !!upiId;
}
