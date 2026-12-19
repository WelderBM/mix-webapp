import { Metadata } from "next";
import { storefrontShareImage } from "@/lib/storefrontShareImage";

export const metadata: Metadata = {
  title: "Fitas em Boa Vista: por metro ou rolo",
  description:
    "Fitas de cetim, decorativas, metalizadas e para laço em Boa Vista - RR. Compre por metro ou rolo fechado e monte seu laço na Mix Novidades.",
  alternates: { canonical: "/fitas" },
  openGraph: {
    url: "/fitas",
    images: [storefrontShareImage],
    title: "Fitas em Boa Vista | Mix Novidades",
    description:
      "Fitas de cetim, decorativas e para laço, por metro ou rolo fechado.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Fitas em Boa Vista | Mix Novidades",
    description:
      "Fitas de cetim, decorativas e para laço, por metro ou rolo fechado.",
  },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
