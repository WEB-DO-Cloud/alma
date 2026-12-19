export function AlmaAuthLogo() {
  return (
    <div className="relative flex h-[78px] items-center justify-center">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 hidden h-[70px] w-[210px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[2px] dark:block"
        style={{
          background:
            "radial-gradient(ellipse at center, rgba(255,255,255,.22) 0%, rgba(210,220,235,.08) 42%, rgba(255,255,255,0) 72%)",
        }}
      />
      <img
        src="/alma-wordmark-metal.png"
        alt="ALMA"
        width={168}
        className="relative z-10 h-auto w-[168px] brightness-[0.3] dark:brightness-100"
      />
    </div>
  );
}
