import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Badge, Button, Card, Chip, EmptyState, Field, Header, IconButton, Screen, SectionTitle, Sheet, Skeleton, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import { deleteMenuItem, listCategories, listMenuItems, saveCategory, saveMenuItem, setCategoryActive, toggleActive, toggleFavourite, type MenuItem } from '@/data/menu';
import { rupeesToPaise, formatPaise } from '@/lib/money';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

function MenuFormSheet({
  visible,
  editing,
  onClose,
  onSaved,
}: {
  visible: boolean;
  editing: MenuItem | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const nameRef = useRef(editing?.name ?? '');
  const sliceRateRef = useRef(editing?.compare_at_price_paise ? String(editing.compare_at_price_paise / 100) : '');
  const rateRef = useRef(editing ? String(editing.price_paise / 100) : '');
  const gstRef = useRef(editing ? String(editing.gst_rate) : '');
  const [openNonce, setOpenNonce] = useState(0);
  const [imageUri, setImageUri] = useState<string | null>(editing?.image_uri ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Reset fields whenever the sheet opens or the item being edited changes.
  useEffect(() => {
    if (!visible) return;
    nameRef.current = editing?.name ?? '';
    sliceRateRef.current = editing?.compare_at_price_paise ? String(editing.compare_at_price_paise / 100) : '';
    rateRef.current = editing ? String(editing.price_paise / 100) : '';
    gstRef.current = editing ? String(editing.gst_rate) : '';
    setImageUri(editing?.image_uri ?? null);
    setError(null);
    setOpenNonce((n) => n + 1);
  }, [visible, editing]);

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, allowsEditing: true, aspect: [1, 1] });
    if (!result.canceled && result.assets[0]) setImageUri(result.assets[0].uri);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const name = nameRef.current.trim();
      const sliceRate = sliceRateRef.current.trim();
      if (!name) throw new Error('Enter an item name.');
      if (rupeesToPaise(rateRef.current) <= 0) throw new Error('Enter the rate.');
      await saveMenuItem({
        id: editing?.id,
        name,
        categoryId: editing?.category_id ?? null,
        pricePaise: rupeesToPaise(rateRef.current),
        compareAtPricePaise: sliceRate ? rupeesToPaise(sliceRate) : null,
        costPaise: editing?.cost_paise ?? 0,
        gstRate: gstRef.current.trim() ? Number(gstRef.current) || 0 : 0,
        sku: editing?.sku ?? null,
        description: editing?.description ?? null,
        imageUri,
        isActive: editing ? editing.is_active === 1 : true,
        isFavourite: editing ? editing.is_favourite === 1 : false,
        prepMinutes: editing?.prep_minutes ?? 8,
        batchCapacity: editing?.batch_capacity ?? 4,
      });
      onClose();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save item.');
    } finally {
      setBusy(false);
    }
  };

  const { colors } = useTheme();

  return (
    <Sheet visible={visible} onClose={onClose} title={editing ? 'Edit item' : 'New item'} tall footer={<Button title={editing ? 'Save changes' : 'Add item'} onPress={() => void save()} loading={busy} />}>
      <Pressable onPress={pickImage} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md }}>
        <View style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.bgSecondary, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {imageUri ? <Image source={{ uri: imageUri }} style={{ width: 64, height: 64 }} /> : <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />}
        </View>
        <View>
          <Txt variant="smallStrong">Photo</Txt>
          <Txt variant="small" tone="muted">Shown on billing tiles</Txt>
        </View>
      </Pressable>
      <Field key={`name-${openNonce}`} label="Item name" defaultValue={nameRef.current} onChangeText={(t) => { nameRef.current = t; }} placeholder="Peri Peri Fries" />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Field key={`slice-${openNonce}`} label="Slice rate (₹, optional)" defaultValue={sliceRateRef.current} onChangeText={(t) => { sliceRateRef.current = t; }} keyboardType="decimal-pad" placeholder="199" containerStyle={{ flex: 1 }} />
        <Field key={`rate-${openNonce}`} label="Rate (₹)" defaultValue={rateRef.current} onChangeText={(t) => { rateRef.current = t; }} keyboardType="decimal-pad" placeholder="120" containerStyle={{ flex: 1 }} />
      </View>
      <Field key={`gst-${openNonce}`} label="GST rate (%, optional)" defaultValue={gstRef.current} onChangeText={(t) => { gstRef.current = t; }} keyboardType="decimal-pad" placeholder="5" hint="Leave empty for no GST." />
      {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
    </Sheet>
  );
}

export default function MenuScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ new?: string }>();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('');

  const categories = useQuery({ queryKey: ['categories', 'all'], queryFn: () => listCategories(true) });
  const items = useQuery({ queryKey: ['menu', categoryId, search, 'all'], queryFn: () => listMenuItems({ categoryId: categoryId ?? undefined, search: search || undefined }) });

  const grouped = useMemo(() => items.data ?? [], [items.data]);

  const [openedFromMore, setOpenedFromMore] = useState(false);
  useEffect(() => {
    if (params.new === '1' && !openedFromMore && categories.data) {
      setOpenedFromMore(true);
      setEditing(null);
      setFormOpen(true);
    }
  }, [params.new, categories.data, openedFromMore]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['menu'] });
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
  };

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (item: MenuItem) => {
    setEditing(item);
    setFormOpen(true);
  };

  const deleteItem = (item: MenuItem) => {
    Alert.alert('Delete item', `Delete "${item.name}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteMenuItem(item.id);
            await refresh();
          } catch (e) {
            Alert.alert('Could not delete', e instanceof Error ? e.message : 'Unknown error');
          }
        },
      },
    ]);
  };

  return (
    <Screen padded scroll>
      <Header
        title="Menu"
        subtitle="Items, prices and categories"
        onBack={() => router.back()}
        right={(
          <View style={{ flexDirection: 'row', gap: spacing.xs }}>
            <IconButton icon="albums-outline" label="Manage categories" onPress={() => setCategoryOpen(true)} />
            <IconButton icon="add" label="Add menu item" tone="brand" onPress={openNew} />
          </View>
        )}
      />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, height: 48, marginTop: spacing.lg }}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search items"
          placeholderTextColor={colors.textSecondary}
          style={{ flex: 1, color: colors.text, fontFamily: font.regular, fontSize: 15, paddingVertical: 0 }}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.md }}>
        <Chip label="All" active={!categoryId} onPress={() => setCategoryId(null)} />
        {(categories.data ?? []).map((category) => (
          <Chip key={category.id} label={`${category.name}${category.active ? '' : ' (off)'}`} active={categoryId === category.id} onPress={() => setCategoryId(category.id)} />
        ))}
      </ScrollView>

      <View style={{ gap: spacing.sm }}>
        {items.isLoading ? (
          <Card style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Skeleton height={54} width={54} radius={radius.md} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton height={14} width="60%" />
                <Skeleton height={11} width="40%" />
                <Skeleton height={14} width="30%" />
              </View>
            </View>
          </Card>
        ) : null}
        {grouped.map((item, index) => (
          <FadeIn key={item.id} delay={Math.min(300, index * 35)}>
          <Card onPress={() => openEdit(item)}>
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <View style={{ width: 54, height: 54, borderRadius: radius.md, backgroundColor: colors.bgSecondary, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {item.image_uri ? <Image source={{ uri: item.image_uri }} style={{ width: 54, height: 54 }} /> : <Ionicons name="fast-food-outline" size={20} color={colors.textSecondary} />}
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Txt variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {item.name}
                  </Txt>
                  {item.is_favourite ? <Ionicons name="star" size={12} color={colors.brand} /> : null}
                  {!item.is_active ? <Badge label="Off" tone="neutral" size="sm" /> : null}
                </View>
                <Txt variant="small" tone="muted">
                  {item.category_name ?? 'No category'}
                </Txt>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 }}>
                  {item.compare_at_price_paise && item.compare_at_price_paise > item.price_paise ? (
                    <Txt variant="small" tone="muted" style={{ textDecorationLine: 'line-through' }}>
                      {formatPaise(item.compare_at_price_paise)}
                    </Txt>
                  ) : null}
                  <Txt variant="bodyStrong">{formatPaise(item.price_paise)}</Txt>
                </View>
              </View>
              <View style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
                <Pressable
                  onPress={() => void toggleFavourite(item.id, item.is_favourite !== 1).then(refresh)}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle favourite"
                  hitSlop={6}
                >
                  <Ionicons name={item.is_favourite ? 'star' : 'star-outline'} size={18} color={colors.brand} />
                </Pressable>
                <Pressable
                  onPress={() => void toggleActive(item.id, item.is_active !== 1).then(refresh)}
                  accessibilityRole="button"
                  accessibilityLabel="Toggle availability"
                  hitSlop={6}
                >
                  <Ionicons name={item.is_active ? 'eye-outline' : 'eye-off-outline'} size={18} color={colors.textSecondary} />
                </Pressable>
                <Pressable
                  onPress={() => deleteItem(item)}
                  accessibilityRole="button"
                  accessibilityLabel="Delete item"
                  hitSlop={6}
                >
                  <Ionicons name="trash-outline" size={18} color={colors.error} />
                </Pressable>
              </View>
            </View>
          </Card>
          </FadeIn>
        ))}
        {!grouped.length && !items.isLoading ? (
          <Card padded={false}>
            <EmptyState
              icon="fast-food-outline"
              title="No menu items yet"
              message="Add items here to make them available on Billing."
              action={<Button title="Add first item" icon="add" full={false} onPress={openNew} />}
            />
          </Card>
        ) : null}
      </View>

      <MenuFormSheet
        visible={formOpen}
        editing={editing}
        onClose={() => setFormOpen(false)}
        onSaved={refresh}
      />

      <Sheet visible={categoryOpen} onClose={() => setCategoryOpen(false)} title="Categories">
        <Field label="New category" value={newCategory} onChangeText={setNewCategory} placeholder="Combos" right={<Pressable onPress={() => { if (newCategory.trim()) void saveCategory({ name: newCategory.trim() }).then(() => { setNewCategory(''); void refresh(); }); }} hitSlop={6}><Txt variant="smallStrong" tone="brand">Add</Txt></Pressable>} />
        <SectionTitle title="All categories" />
        {(categories.data ?? []).map((category) => (
          <View key={category.id} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.sm }}>
            <Txt variant="bodyStrong">{category.name}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <Badge label={category.active ? 'Active' : 'Hidden'} tone={category.active ? 'success' : 'neutral'} size="sm" />
              <Pressable onPress={() => void setCategoryActive(category.id, !category.active).then(refresh)} accessibilityRole="button" hitSlop={6}>
                <Txt variant="smallStrong" tone="brand">{category.active ? 'Hide' : 'Show'}</Txt>
              </Pressable>
            </View>
          </View>
        ))}
      </Sheet>
    </Screen>
  );
}
