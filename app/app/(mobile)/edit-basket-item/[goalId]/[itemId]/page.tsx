import type { Metadata } from 'next';
import { BucketLineItemFormScreen } from '@/src/routes/BucketLineItemForm/BucketLineItemFormScreen';

export const metadata: Metadata = {
  title: 'Edit basket item · Dreda',
};

export default async function EditBucketItemPage({ params, searchParams }: PageProps<'/edit-basket-item/[goalId]/[itemId]'>) {
  const { goalId, itemId } = await params;
  const { month } = await searchParams;
  return <BucketLineItemFormScreen goalId={decodeURIComponent(goalId)} itemId={decodeURIComponent(itemId)} month={typeof month === 'string' ? month : undefined} />;
}
