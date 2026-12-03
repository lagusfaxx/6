import ForumFeed from "../../_components/ForumFeed";

export default async function CategoryPage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  return <ForumFeed initialCategory={decodeURIComponent(params.slug)} />;
}
