// MIT © 2026 VibezZzCoder. Fit the shared pool quad to the finished path.
export function registerParkPool(city,x,z){
  if(!city.lampPools)return;
  const floor=city.sfDestinationFloorAt;
  city.lampPools.add(x,floor(x,z),z,4.4,0xffdbac,
    (floor(x+1,z)-floor(x-1,z))/2,(floor(x,z+1)-floor(x,z-1))/2);
}
