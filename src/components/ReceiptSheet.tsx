import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Button, Sheet, Txt } from '@/components/ui';
import { buildReceiptContext, printOrder, receiptNodes } from '@/print/print';
import type { ReceiptContext } from '@/print/templates';
import { shareTextFile } from '@/lib/exports';
import { getPrinterSettings } from '@/data/settings';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { ReceiptView } from './ReceiptPreview';
import { spacing } from '@/theme/tokens';

export function ReceiptSheet({
  orderId,
  template,
  visible,
  onClose,
  autoPrint,
}: {
  orderId: string | null;
  template: 'token' | 'bill';
  visible: boolean;
  onClose: () => void;
  autoPrint?: boolean;
}) {
  const { colors } = useTheme();
  const [ctx, setCtx] = useState<ReceiptContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const refreshSync = useSync((state) => state.refresh);

  useEffect(() => {
    let active = true;
    if (!visible || !orderId) return;
    setCtx(null);
    setError(null);
    setMessage(null);
    buildReceiptContext(orderId)
      .then((value) => {
        if (active) setCtx(value);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : 'Could not load receipt.');
      });
    return () => {
      active = false;
    };
  }, [orderId, visible]);

  // Print by itself only when a printer is saved on this phone. With no printer
  // the bill just shows, so the cashier is never stuck on a print screen.
  useEffect(() => {
    if (!(visible && autoPrint && orderId && ctx && !printing && !message)) return;
    void getPrinterSettings()
      .then((printer) => {
        if (printer?.address) void handlePrint();
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, visible, autoPrint]);

  const handlePrint = async () => {
    if (!orderId || printing) return;
    setPrinting(true);
    try {
      const result = await printOrder(orderId, template);
      setMessage(result.printed ? 'Sent to printer.' : result.reason ?? 'Printed to preview only.');
      void refreshSync();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Print failed.');
    } finally {
      setPrinting(false);
    }
  };

  const share = async () => {
    if (!ctx || !orderId) return;
    const { receiptPreviewText } = await import('@/print/print');
    const text = receiptPreviewText(ctx, template);
    await shareTextFile(`fryz-${template}-${ctx.order.token_no}.txt`, text, 'text/plain');
  };

  const width = (ctx?.paperWidth ?? 58) === 80 ? 48 : 32;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={template === 'token' ? 'Token receipt' : 'Final bill'}
      tall
      footer={
        <View style={{ gap: spacing.sm }}>
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Button title={printing ? 'Printing…' : 'Print'} icon="print-outline" onPress={() => void handlePrint()} loading={printing} style={{ flex: 1 }} />
            <Button title="Share text" variant="outline" icon="share-outline" onPress={() => void share()} style={{ flex: 1 }} />
          </View>
          <Button title="Close" variant="ghost" onPress={onClose} />
        </View>
      }
    >
      {!ctx && !error ? (
        <View style={{ paddingVertical: spacing.xxl, alignItems: 'center' }}>
          <ActivityIndicator color={colors.brand} />
        </View>
      ) : null}
      {error ? (
        <Txt variant="small" tone="error" align="center">
          {error}
        </Txt>
      ) : null}
      {ctx ? (
        <View style={{ gap: spacing.md }}>
          {message ? (
            <View style={{ flexDirection: 'row', gap: 8, backgroundColor: colors.bgSecondary, borderRadius: 12, padding: spacing.md }}>
              <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
              <Txt variant="small" tone={message === 'Please connect printer.' ? 'warning' : 'muted'} style={{ flex: 1 }}>
                {message}
              </Txt>
            </View>
          ) : null}
          <ReceiptView nodes={receiptNodes(ctx, template)} width={width} qrValue={ctx.publicUrl} />
          <Txt variant="small" tone="muted" align="center">
            {ctx.paperWidth} mm layout · {ctx.items.length} item{ctx.items.length === 1 ? '' : 's'}
          </Txt>
        </View>
      ) : null}
    </Sheet>
  );
}
