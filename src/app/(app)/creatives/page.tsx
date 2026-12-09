import { redirect } from "next/navigation";

// Old route kept working: the asset library lives under Creative Manager.
export default function CreativesRedirect() {
  redirect("/creative-manager/assets");
}
