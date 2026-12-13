'use client';

// A basket (B4) and an item (B5), money planning brief, revision 4, 5.4.
// The brief has no wide design for them yet, so from 768px up they keep the
// web basket and item screens (docs/UI-LINES.md). The forms use the phone
// layout on every width.

import dynamic from 'next/dynamic';
import { DeviceSplit } from '@/src/shared/device/DeviceSplit';
import { BasketScreen as PhoneBasket } from '@/src/phone/screens/Basket/BasketScreen';
import { ItemScreen as PhoneItem } from '@/src/phone/screens/Basket/ItemScreen';
import { ItemForm as PhoneItemForm } from '@/src/phone/screens/Basket/ItemForm';
import { BasketForm as PhoneBasketForm } from '@/src/phone/screens/Basket/BasketForm';

const WebBasket = dynamic(() => import('@/src/screens/PlanningBucket/PlanningBucketScreen').then((m) => m.PlanningBucketScreen), { ssr: false });
const WebItem = dynamic(() => import('@/src/screens/PlanningItem/PlanningItemScreen').then((m) => m.PlanningItemScreen), { ssr: false });

export function BasketScreen({ basketId }: { basketId: string }) {
  return <DeviceSplit phone={<PhoneBasket basketId={basketId} />} web={<WebBasket bucketId={basketId} />} />;
}

export function ItemScreen({ basketId, itemId }: { basketId: string; itemId: string }) {
  return <DeviceSplit phone={<PhoneItem basketId={basketId} itemId={itemId} />} web={<WebItem bucketId={basketId} itemId={itemId} />} />;
}

export function ItemForm() {
  return <PhoneItemForm />;
}

export function BasketForm() {
  return <PhoneBasketForm />;
}
