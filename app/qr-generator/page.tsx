import QrGenerator from "@/components/QrGenerator";
import { APP_NAME } from "@/lib/brand";

export const metadata = { title: `Team QR codes · ${APP_NAME}` };

export default function QrGeneratorPage() {
  return <QrGenerator />;
}
