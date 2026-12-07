import Join from "@/components/Join";

export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const sp = await searchParams;
  return <Join initialCode={typeof sp.code === "string" ? sp.code : ""} />;
}
