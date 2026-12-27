import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Chip, Field, Sheet, Txt } from '@/components/ui';
import { listAddOns, listCategories, listMenuItems, listVariants, type MenuItem } from '@/data/menu';
import { getMemoryMenuCache, readMenuCache, writeMenuCache } from '@/data/menuCache';
import { formatPaise } from '@/lib/money';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

function ProductSkeleton({ columns }: { columns: number }) {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.9, duration: 720, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 720, useNativeDriver: true }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);

  return (
    <Animated.View
      style={{
        width: `${100 / columns - 2.5}%` as never,
        height: 156,
        padding: spacing.sm,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
        opacity,
      }}
    >
      <View style={{ height: 62, borderRadius: radius.md, backgroundColor: colors.bgSecondary }} />
      <View style={{ width: '72%', height: 11, borderRadius: radius.pill, backgroundColor: colors.bgSecondary, marginTop: spacing.sm }} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.sm }}>
        <View style={{ width: '38%', height: 12, borderRadius: radius.pill, backgroundColor: colors.bgSecondary }} />
        <View style={{ width: 24, height: 24, borderRadius: radius.pill, backgroundColor: colors.bgSecondary }} />
      </View>
    </Animated.View>
  );
}

export type AddPayload = {
  menuItemId: string;
  name: string;
  unitPricePaise: number;
  gstRate: number;
  variantName?: string | null;
  addons?: { name: string; pricePaise: number }[] | null;
  notes?: string | null;
};

export function ProductBrowser({
  onAdd,
  columns = 2,
  headerless,
  cartQty,
  onIncrementQty,
  onDecrementQty,
}: {
  onAdd: (payload: AddPayload) => void;
  columns?: number;
  headerless?: boolean;
  cartQty?: (menuItemId: string) => number;
  onIncrementQty?: (menuItemId: string) => void;
  onDecrementQty?: (menuItemId: string) => void;
}) {
  const { colors } = useTheme();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [cachedMenu, setCachedMenu] = useState<MenuItem[] | null>(() => getMemoryMenuCache());

  useEffect(() => {
    if (cachedMenu) return;
    readMenuCache().then((v) => { if (v) setCachedMenu(v); }).catch(() => {});
  }, [cachedMenu]);
  const [optionsFor, setOptionsFor] = useState<MenuItem | null>(null);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [variant, setVariant] = useState<{ id: string; name: string; price_delta_paise: number } | null>(null);

  const categories = useQuery({ queryKey: ['categories'], queryFn: () => listCategories() });
  const items = useQuery({
    queryKey: ['menu', categoryId, search],
    queryFn: () => listMenuItems({ categoryId: categoryId ?? undefined, search: search || undefined, activeOnly: true }),
    initialData: cachedMenu && !search && !categoryId ? cachedMenu : undefined,
    staleTime: 60_000,
    placeholderData: (prev) => prev ?? (cachedMenu && !search && !categoryId ? cachedMenu : undefined),
  });

  useEffect(() => {
    if (items.data && items.data.length && !search && !categoryId) {
      void writeMenuCache(items.data);
    }
  }, [items.data, search, categoryId]);
  const addons = useQuery({ queryKey: ['addons'], queryFn: listAddOns });
  const variants = useQuery({
    queryKey: ['variants', optionsFor?.id],
    queryFn: () => (optionsFor ? listVariants(optionsFor.id) : Promise.resolve([])),
    enabled: !!optionsFor,
  });

  const grid = useMemo(() => {
    const data = items.data ?? [];
    return data;
  }, [items.data]);
  const hasMenuData = items.data !== undefined;

  const openOptions = (item: MenuItem) => {
    setOptionsFor(item);
    setSelectedAddons([]);
    setNote('');
    setVariant(null);
  };

  const optionsTotal = useMemo(() => {
    if (!optionsFor) return 0;
    const addonTotal = (addons.data ?? [])
      .filter((addon) => selectedAddons.includes(addon.id))
      .reduce((sum, addon) => sum + addon.price_paise, 0);
    return optionsFor.price_paise + (variant?.price_delta_paise ?? 0) + addonTotal;
  }, [addons.data, optionsFor, selectedAddons, variant]);

  return (
    <View style={{ flex: 1 }}>
      {!headerless ? (
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              backgroundColor: colors.bgSecondary,
              borderRadius: radius.xl,
              borderWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: spacing.md,
              height: 52,
            }}
          >
            <Ionicons name="search" size={18} color={colors.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search menu"
              placeholderTextColor={colors.textSecondary}
              style={{ flex: 1, color: colors.text, fontFamily: font.regular, fontSize: 15 }}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
            />
            {items.isFetching && hasMenuData ? <ActivityIndicator size="small" color={colors.brandDark} /> : null}
            {search ? (
              <Pressable
                onPress={() => setSearch('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                hitSlop={6}
                style={({ pressed }) => ({ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, opacity: pressed ? 0.65 : 1 })}
              >
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, flexShrink: 0 }}
            contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.sm }}
          >
            <Chip label="All" active={!categoryId} onPress={() => setCategoryId(null)} />
            {(categories.data ?? []).map((category) => (
              <Chip key={category.id} label={category.name} active={categoryId === category.id} onPress={() => setCategoryId(category.id)} />
            ))}
          </ScrollView>
        </>
      ) : null}

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        decelerationRate="fast"
        contentContainerStyle={{ paddingBottom: 112 }}
      >
        {items.isLoading ? (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Loading menu items"
            accessibilityState={{ busy: true }}
            style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.sm }}
          >
            {Array.from({ length: columns * 3 }).map((_, i) => (
              <ProductSkeleton key={i} columns={columns} />
            ))}
          </View>
        ) : null}
        {items.isError && !hasMenuData ? (
          <View style={{ alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg }}>
            <Ionicons name="cloud-offline-outline" size={30} color={colors.textSecondary} />
            <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>
              Couldn’t load the menu
            </Txt>
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: 2, marginBottom: spacing.md }}>
              Check your connection and try again.
            </Txt>
            <Button title="Try again" icon="refresh-outline" size="sm" onPress={() => void items.refetch()} full={false} />
          </View>
        ) : null}
        {!items.isLoading && !items.isError && grid.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: spacing.xxl }}>
            <Ionicons name="fast-food-outline" size={30} color={colors.textSecondary} />
            <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>
              {search ? 'No item matches' : 'No menu items yet'}
            </Txt>
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: 2 }}>
              {search ? 'Try another name.' : 'Add items in More → Menu.'}
            </Txt>
          </View>
        ) : null}
        {!items.isLoading && (hasMenuData || !items.isError) ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'stretch', alignContent: 'flex-start', rowGap: spacing.sm }}>
            {grid.map((item) => {
              const outOfStock = item.has_recipe && item.available_servings !== null && (item.available_servings ?? 0) <= 0;
              const width = `${100 / columns - 2.5}%`;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => onAdd({ menuItemId: item.id, name: item.name, unitPricePaise: item.price_paise, gstRate: item.gst_rate })}
                  onLongPress={() => openOptions(item)}
                  delayLongPress={280}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${formatPaise(item.price_paise)}`}
                  android_ripple={{ color: colors.bgSecondary }}
                  style={({ pressed }) => ({
                    width: width as never,
                    backgroundColor: colors.card,
                    borderRadius: radius.lg,
                    borderWidth: 1,
                    borderColor: colors.border,
                    padding: 8,
                    overflow: 'hidden',
                    opacity: outOfStock ? 0.55 : pressed ? 0.8 : 1,
                    height: 156,
                    // The name and the two prices stay together at the top. No
                    // empty space grows between them.
                    justifyContent: 'flex-start',
                    elevation: 1,
                    shadowColor: '#1A1C1A',
                    shadowOpacity: 0.05,
                    shadowRadius: 5,
                    shadowOffset: { width: 0, height: 2 },
                  })}
                >
                  <View>
                    <View style={{ height: 58, borderRadius: radius.md, backgroundColor: colors.bgSecondary, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                      {item.image_uri ? (
                        <Image
                          source={{ uri: item.image_uri }}
                          style={{ width: '100%', height: '100%' }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={160}
                        />
                      ) : (
                        <Ionicons name="fast-food-outline" size={22} color={colors.textSecondary} />
                      )}
                      {item.is_favourite ? (
                        <View style={{ position: 'absolute', top: 4, right: 4 }}>
                          <Ionicons name="star" size={13} color={colors.brand} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={{ fontFamily: font.semibold, fontSize: 12.5, lineHeight: 16, color: colors.text, marginTop: 3 }} numberOfLines={2}>
                      {item.name}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 4, marginTop: 2, minHeight: 24 }}>
                    <View style={{ flexShrink: 1, minWidth: 0, overflow: 'hidden' }}>
                      {item.compare_at_price_paise && item.compare_at_price_paise > item.price_paise ? (
                        <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary, textDecorationLine: 'line-through', fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                          {formatPaise(item.compare_at_price_paise)}
                        </Text>
                      ) : null}
                      <Text
                        style={{ fontFamily: font.bold, fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] }}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.75}
                      >
                        {formatPaise(item.price_paise)}
                      </Text>
                    </View>
                    {outOfStock ? (
                      <Badge label="Out" tone="error" size="sm" />
                    ) : cartQty && cartQty(item.id) > 0 ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                        <Pressable
                          onPress={(e) => { e.stopPropagation(); onDecrementQty?.(item.id); }}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove one ${item.name}`}
                          hitSlop={4}
                          style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Ionicons name="remove" size={13} color={colors.text} />
                        </Pressable>
                        <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text, minWidth: 14, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{cartQty(item.id)}</Text>
                        <Pressable
                          onPress={(e) => { e.stopPropagation(); onIncrementQty?.(item.id); }}
                          accessibilityRole="button"
                          accessibilityLabel={`Add one ${item.name}`}
                          hitSlop={4}
                          style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Ionicons name="add" size={13} color="#202321" />
                        </Pressable>
                      </View>
                    ) : (
                      <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Ionicons name="add" size={13} color={colors.text} />
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <Sheet
        visible={!!optionsFor}
        onClose={() => setOptionsFor(null)}
        title={optionsFor?.name}
        footer={
          <Button
            title={`Add · ${formatPaise(optionsTotal)}`}
            icon="add"
            onPress={() => {
              if (!optionsFor) return;
              const chosen = (addons.data ?? []).filter((addon) => selectedAddons.includes(addon.id));
              onAdd({
                menuItemId: optionsFor.id,
                name: optionsFor.name,
                unitPricePaise: optionsFor.price_paise + (variant?.price_delta_paise ?? 0),
                gstRate: optionsFor.gst_rate,
                variantName: variant?.name ?? null,
                addons: chosen.map((addon) => ({ name: addon.name, pricePaise: addon.price_paise })),
                notes: note.trim() || null,
              });
              setOptionsFor(null);
            }}
          />
        }
      >
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          Base price {formatPaise(optionsFor?.price_paise ?? 0)}
        </Txt>
        {(variants.data ?? []).length > 0 ? (
          <>
            <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>
              Variant
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
              {(variants.data ?? []).map((option) => (
                <Chip
                  key={option.id}
                  label={`${option.name}${option.price_delta_paise ? ` +${formatPaise(option.price_delta_paise)}` : ''}`}
                  active={variant?.id === option.id}
                  onPress={() => setVariant(variant?.id === option.id ? null : option)}
                />
              ))}
            </View>
          </>
        ) : null}
        {(addons.data ?? []).length > 0 ? (
          <>
            <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>
              Add-ons
            </Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
              {(addons.data ?? []).map((addon) => (
                <Chip
                  key={addon.id}
                  label={`${addon.name} +${formatPaise(addon.price_paise)}`}
                  active={selectedAddons.includes(addon.id)}
                  onPress={() =>
                    setSelectedAddons((current) =>
                      current.includes(addon.id) ? current.filter((id) => id !== addon.id) : [...current, addon.id],
                    )
                  }
                />
              ))}
            </View>
          </>
        ) : null}
        <Field label="Kitchen note" value={note} onChangeText={setNote} placeholder="Less salt, extra crispy…" multiline />
      </Sheet>
    </View>
  );
}
