export interface SubscriptionProfile {
  plan_tier: string | null;
  subscription_end_date: string | null;
}

export function hasActiveProSubscription(
  profile: SubscriptionProfile | null | undefined,
  now = Date.now(),
): boolean {
  return Boolean(
    profile?.plan_tier === "pro" &&
    (!profile.subscription_end_date || new Date(profile.subscription_end_date).getTime() > now),
  );
}
