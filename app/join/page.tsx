import Join from "@/components/Join";

// /join?team=TEAMCODE (from a team's QR code), or /join?code=GAME when the host has made no teams.
export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const sp = await searchParams;
  return (
    <Join
      initialCode={typeof sp.code === "string" ? sp.code : ""}
      initialTeam={typeof sp.team === "string" ? sp.team : ""}
    />
  );
}
