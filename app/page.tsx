import Screen from "@/components/Screen";

// Big screen for the projector. Optional ?code=XXXX to pin a specific game.
export default async function Home({ searchParams }: PageProps<"/">) {
  const sp = await searchParams;
  const code = typeof sp.code === "string" ? sp.code : null;
  return <Screen code={code} />;
}
