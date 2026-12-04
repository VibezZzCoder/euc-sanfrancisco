// SF Spin-off: EUC Thrills — © 2026 VibezZzCoder — MIT.
// Full-tier opening profiles are surveyed after every street owner has registered.
export const useHouseSidewalks = true;
// DataSF regional records replaced by the five authored Twin Peaks structures.
export const peakBuildingIds = [70358, 70359, 70899, 70941, 70944];

export function isSutroMast(building) {
  const side = Math.max(building.w, building.d);
  if (building.height <= 80 || side >= 10 || building.height <= 15 * side) return false;
  if (Math.hypot(building.x + 4451.7, building.z - 3737.7) <= 1) return true;
  console.warn(`Retaining slender regional building ${building.sourceOrdinal} outside the Sutro site`);
  return false;
}
