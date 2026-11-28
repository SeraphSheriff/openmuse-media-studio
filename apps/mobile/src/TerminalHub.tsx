import { Text } from "react-native";
import { Card, colors, s } from "./ui";

export function TerminalHub() {
  return (
    <Card>
      <Text style={s.title}>Terminal Hub</Text>
      <Text style={{ color: colors.muted, fontSize: 13 }}>
        Multi-pane PTY terminals are available on the OpenMuse Web Studio interface.
      </Text>
    </Card>
  );
}
