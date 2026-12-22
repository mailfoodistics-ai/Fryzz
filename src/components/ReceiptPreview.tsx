import QRCode from 'react-native-qrcode-svg';
import { View, Text } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';
import type { ReceiptNode, LineAlign } from '@/print/templates';


/**
 * On-screen rendering of a receipt. Mirrors the printed ESC/POS output so the
 * operator can check the paper layout, share it as text, or print it.
 */
export function ReceiptView({ nodes, width = 32, qrValue }: { nodes: ReceiptNode[]; width?: number; qrValue?: string | null }) {
  const { colors } = useTheme();
  const big = width > 36;
  const align = (value?: LineAlign): 'left' | 'center' | 'right' => (value === 'center' ? 'center' : value === 'right' ? 'right' : 'left');

  return (
    <View
      style={{
        backgroundColor: '#FFFFFF',
        borderRadius: radius.md,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.xl,
        borderWidth: 1,
        borderColor: '#E3E1DA',
      }}
    >
      {nodes.map((node, index) => {
        switch (node.type) {
          case 'brand':
            return (
              <Text key={index} style={{ fontFamily: font.bold, fontSize: 24, letterSpacing: 2, color: '#B97920', textAlign: 'center', marginBottom: 2 }}>
                {node.text ?? 'FRYZ'}
              </Text>
            );
          case 'text': {
            const size = node.emphasis === 'huge' ? 56 : node.emphasis === 'big' ? 18 : node.emphasis === 'bold' ? 14 : 12;
            return (
              <Text
                key={index}
                style={{
                  fontFamily: node.emphasis && node.emphasis !== 'normal' ? font.bold : font.regular,
                  fontSize: size,
                  lineHeight: size * 1.25,
                  color: node.muted ? '#747872' : '#202321',
                  textAlign: align(node.align),
                }}
              >
                {node.text}
              </Text>
            );
          }
          case 'row':
            return (
              <View key={index} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, marginVertical: 1 }}>
                <Text style={{ fontFamily: node.bold ? font.bold : font.regular, fontSize: 12, color: node.muted ? '#747872' : '#202321', flex: 1 }}>
                  {node.left}
                </Text>
                <Text style={{ fontFamily: node.bold ? font.bold : font.regular, fontSize: 12, color: node.muted ? '#747872' : '#202321', fontVariant: ['tabular-nums'] }}>
                  {node.right}
                </Text>
              </View>
            );
          case 'divider':
            return <View key={index} style={{ borderBottomWidth: 1, borderStyle: 'dashed', borderColor: '#C9C6BD', marginVertical: spacing.sm }} />;
          case 'space':
            return <View key={index} style={{ height: spacing.sm }} />;
          case 'qr':
            return (
              <View key={index} style={{ alignItems: 'center', marginVertical: spacing.md }}>
                <QRCode value={node.value || qrValue || 'FRYZ'} size={big ? 156 : 128} color="#202321" backgroundColor="#FFFFFF" ecl="M" />
                {node.caption ? (
                  <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1, color: '#202321', marginTop: spacing.sm, textAlign: 'center' }}>
                    {node.caption}
                  </Text>
                ) : null}
              </View>
            );
          case 'ornament':
            return (
              <Text key={index} style={{ fontFamily: font.bold, fontSize: 12, letterSpacing: 4, color: '#B97920', textAlign: 'center', marginVertical: spacing.xs }}>
                * * *
              </Text>
            );
          case 'note':
            return (
              <Text key={index} style={{ fontFamily: font.regular, fontSize: 11, color: '#747872', textAlign: align(node.align) }}>
                {node.text}
              </Text>
            );
          default:
            return null;
        }
      })}
    </View>
  );
}
