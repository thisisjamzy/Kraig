'use client';

// New basket and Edit basket: the shared form (src/forms/BasketForm), as a
// side peek on wide screens and a full-screen form on a phone.

import { BasketForm } from '@/src/forms/BasketForm/BasketForm';

export function CreateBucketScreen() {
  return <BasketForm />;
}

/** `focus`: the field to open at (an About row on the basket's page): name, type, kind, funding or notes. */
export function EditBucketScreen({ basketId, focus }: { basketId: string; focus?: string }) {
  return <BasketForm basketId={basketId} focus={focus} />;
}
