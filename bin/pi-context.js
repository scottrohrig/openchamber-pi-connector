// Loaded only in connector-managed Pi sessions. Keep attached context separate
// from the user's displayed prompt and persist it in Pi's session history.
export default function (pi) {
  pi.registerCommand("ocpi-internal-synthetic", {
    description: "Internal OpenChamber context bridge",
    handler: (args) => {
      const item = JSON.parse(Buffer.from(args, "base64url").toString("utf8"));
      if (typeof item.id !== "string" || typeof item.text !== "string" || !item.text.trim()) {
        throw new Error("Invalid synthetic context");
      }
      pi.sendMessage({
        customType: "openchamber-synthetic",
        content: item.text,
        display: false,
        details: { id: item.id },
      }, { triggerTurn: false });
    },
  });
}
