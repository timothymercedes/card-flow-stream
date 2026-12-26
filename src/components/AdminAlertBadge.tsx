import { Link } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useManagementAttention } from "@/hooks/useManagementAttention";
import { ManagementCount } from "./ManagementCount";
export function AdminAlertBadge() {
  const { staff } = useManagementAttention();
  if (!staff) return null;
  return <Link to="/admin" title="Management attention" aria-label="Open management attention" className="relative flex min-h-8 items-center gap-1 rounded-full bg-muted px-2"><ShieldAlert className="h-4 w-4 text-primary" /><ManagementCount /></Link>;
}
