import Play from "@/components/Play";

export default async function PlayPage({ searchParams }: PageProps<"/play">) {
  const sp = await searchParams;
  return <Play code={typeof sp.code === "string" ? sp.code.toUpperCase() : ""} />;
}
