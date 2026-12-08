import Admin from "@/components/Admin";
import { APP_NAME } from "@/lib/brand";

export const metadata = { title: `Host · ${APP_NAME}` };

export default function AdminPage() {
  return <Admin />;
}
