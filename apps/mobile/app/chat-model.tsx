import { Redirect } from "expo-router";

// Old shortcuts must not reopen a chat picker, even with a saved opt-in.
export default function ChatModelScreen() {
  return <Redirect href="/" />;
}
