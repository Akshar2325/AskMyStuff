/** Each page of the app fades in when it opens. */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="enter h-full">{children}</div>;
}
