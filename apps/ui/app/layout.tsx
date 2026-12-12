import './globals.css';
export const metadata = {
  title: 'JARVIS | Personal Desktop AI Assistant',
  description: 'Windows 10/11 Iron Man style holographic HUD personal AI assistant'
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
