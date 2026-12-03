"use client";
import { useState } from "react";
import { httpBatchStreamLink } from "@trpc/client";
import { trpc, TRPCProvider } from "./trpcClient";
import { getQueryClient } from "@/app/providersQueryClientUtils";
import { isServer } from "@tanstack/react-query";

export default function TrpcProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const url = isServer ? "http://localhost:3000/api/trpc/" : "/api/trpc";

  const queryClient = getQueryClient();
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        // each answer comes back as soon as it is ready, not when the
        // batch's slowest is (a course's files no longer wait for Canvas)
        httpBatchStreamLink({
          url,
          maxURLLength: 10_000, // limit number of batched requests
        }),
      ],
    }),
  );

  // return (
  //   <trpc.Provider client={trpcClient} queryClient={getQueryClient()}>
  //     {children}
  //   </trpc.Provider>
  // );
  return (
    <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
      {children}
    </TRPCProvider>
  );
}
