'use client';

// A basket (B4) and an item (B5), money planning brief, revision 4, 5.4.
// The phone layout on every width: the brief has no wide design for them.

import { BasketScreen as PhoneBasket } from '@/src/phone/screens/Basket/BasketScreen';
import { ItemScreen as PhoneItem } from '@/src/phone/screens/Basket/ItemScreen';
import { ItemForm as PhoneItemForm } from '@/src/phone/screens/Basket/ItemForm';
import { BasketForm as PhoneBasketForm } from '@/src/phone/screens/Basket/BasketForm';

export function BasketScreen({ basketId }: { basketId: string }) {
  return <PhoneBasket basketId={basketId} />;
}

export function ItemScreen({ basketId, itemId }: { basketId: string; itemId: string }) {
  return <PhoneItem basketId={basketId} itemId={itemId} />;
}

export function ItemForm() {
  return <PhoneItemForm />;
}

export function BasketForm() {
  return <PhoneBasketForm />;
}
