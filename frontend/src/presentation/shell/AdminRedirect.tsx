import { useEffect } from "react";
import { navigate } from "../../application/router";

export function AdminRedirect() {
  useEffect(() => { navigate("/admin/resumen", { replace: true }); }, []);
  return null;
}
