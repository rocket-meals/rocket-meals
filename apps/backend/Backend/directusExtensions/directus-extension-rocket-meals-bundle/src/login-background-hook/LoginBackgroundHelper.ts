export type LoginBackgroundCanteen = {
  id: string;
  sort?: number | null;
  date_created?: string | Date | null;
  building_image?: string | null;
};

/**
 * Picks the canteen whose photo is shown behind the sign in: the one most users chose in their
 * profile. Only canteens with a photo (of their building) count. Without any user data (a new
 * tenant) it is the first canteen by sort, then by creation (the first one the import created).
 */
export class LoginBackgroundHelper {
  static pickCanteen(canteens: LoginBackgroundCanteen[], usersPerCanteen: Record<string, number>): LoginBackgroundCanteen | null {
    const withPhoto = canteens.filter(canteen => !!canteen.building_image);
    if (withPhoto.length === 0) {
      return null;
    }
    const byOrder = [...withPhoto].sort(LoginBackgroundHelper.compareOrder);
    const users = (canteen: LoginBackgroundCanteen) => usersPerCanteen[canteen.id] ?? 0;
    // Stable: with the same number of users the order above decides
    return byOrder.reduce((best, canteen) => (users(canteen) > users(best) ? canteen : best), byOrder[0]!);
  }

  private static compareOrder(a: LoginBackgroundCanteen, b: LoginBackgroundCanteen): number {
    const sortA = a.sort ?? Number.MAX_SAFE_INTEGER;
    const sortB = b.sort ?? Number.MAX_SAFE_INTEGER;
    if (sortA !== sortB) {
      return sortA - sortB;
    }
    const createdA = a.date_created ? new Date(a.date_created).getTime() : Number.MAX_SAFE_INTEGER;
    const createdB = b.date_created ? new Date(b.date_created).getTime() : Number.MAX_SAFE_INTEGER;
    return createdA - createdB;
  }
}
