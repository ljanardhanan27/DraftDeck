import React from 'react';

export const FooterDisclaimer: React.FC = () => (
  <footer className="mt-10 border-t border-slate-800 bg-[#080D18] px-4 py-6 text-center text-xs text-slate-400">
    <p className="mx-auto max-w-3xl leading-relaxed">
      This material is unofficial and is not endorsed by Supercell. For more information see
      Supercell&apos;s Fan Content Policy:{' '}
      <a
        href="https://supercell.com/en/fan-content-policy/"
        target="_blank"
        rel="noreferrer"
        className="text-blue-400 underline hover:text-blue-300"
      >
        www.supercell.com/fan-content-policy
      </a>
      .
    </p>
  </footer>
);
