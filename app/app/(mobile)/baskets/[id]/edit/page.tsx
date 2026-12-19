import type { Metadata } from 'next';
import { EditBucketScreen } from '@/src/screens/CreateBucket/CreateBucketScreen';

export const metadata: Metadata = {
  title: 'Edit basket · Dreda',
};

export default async function EditBasketPage({ params, searchParams }: PageProps<'/baskets/[id]/edit'>) {
  const { id } = await params;
  const { focus } = await searchParams;
  return <EditBucketScreen basketId={decodeURIComponent(id)} focus={typeof focus === 'string' ? focus : undefined} />;
}
