import { Routes, Route } from "react-router-dom";
import { SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import Home from "@/pages/Home";
import Invite from "@/pages/Invite";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <ClerkAuthProvider>
      <Routes>
        <Route path="/sign-in/*" element={<div className="grid min-h-svh place-items-center bg-[#08070d] p-4"><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp /></div>} />
        <Route path="/sign-up/*" element={<div className="grid min-h-svh place-items-center bg-[#08070d] p-4"><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" /></div>} />
        <Route path="/invite/:token" element={<Invite />} />
        <Route path="/" element={<Home />} />
      </Routes>
    </ClerkAuthProvider>
  );
}
