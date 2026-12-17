import { useAuth } from "@clerk/react";
import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";

export const PENDING_INVITE_KEY = "vq-pending-invite";

/** /invite/:token — remember the token, then send the visitor home (signed in) or to sign-up. Home accepts it. */
export default function Invite() {
  const { token = "" } = useParams();
  const { isLoaded, isSignedIn } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!isLoaded) return;
    if (token) localStorage.setItem(PENDING_INVITE_KEY, token);
    navigate(isSignedIn ? "/" : "/sign-up", { replace: true });
  }, [isLoaded, isSignedIn, token, navigate]);
  return <div data-testid="invite-redirecting" className="grid min-h-svh place-items-center bg-[#3a4458] font-heading text-lg font-bold uppercase text-white">Joining your friend…</div>;
}
