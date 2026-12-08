import Join from "@/components/Join";

// /join?team=TEAMCODE, from a team's QR code. Without it, players pick their team from a list.
// ?code=GAME pins a game (used when a phone is sent back here to rejoin).
export default async function JoinPage({ searchParams }: PageProps<"/join">) {
  const sp = await searchParams;
  return (
    <Join
      initialCode={typeof sp.code === "string" ? sp.code : ""}
      initialTeam={typeof sp.team === "string" ? sp.team : ""}
    />
  );
}
