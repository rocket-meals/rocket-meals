import { RefObject, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, LayoutChangeEvent } from 'react-native';

/** Last measured sizes, so a list that mounts again starts below its header without a visible jump. */
class HiddenListHeaderSizes {
	static header = 0;
}

/**
 * Hides the first part of a list header above the visible area: the list starts right below it and
 * scrolling up reveals it. Pull to refresh only starts at the very top, so it takes a further pull.
 *
 * `resetKey` changes when the list mounts again (e.g. after a loading indicator replaced it).
 */
export default function useHiddenListHeader<T>(listRef: RefObject<FlatList<T> | null>, resetKey: unknown) {
	const sizesRef = useRef({ viewport: 0, content: 0 });
	const pendingRef = useRef(true);
	const [heights, setHeights] = useState({ header: HiddenListHeaderSizes.header, viewport: 0 });

	const hideIfReady = useCallback(() => {
		const { viewport, content } = sizesRef.current;
		const header = HiddenListHeaderSizes.header;
		// Content that is too short would clamp the offset: wait for the minimum height to apply
		if (!pendingRef.current || !header || !viewport || content < viewport + header - 1) return;
		pendingRef.current = false;
		listRef.current?.scrollToOffset({ offset: header, animated: false });
	}, [listRef]);

	const hideHeader = useCallback(() => {
		pendingRef.current = true;
		hideIfReady();
	}, [hideIfReady]);

	/** The list is about to unmount: its content size no longer counts. */
	const resetHeader = useCallback(() => {
		sizesRef.current.content = 0;
		pendingRef.current = true;
	}, []);

	const onHeaderLayout = useCallback((event: LayoutChangeEvent) => {
		const header = Math.ceil(event.nativeEvent.layout.height);
		HiddenListHeaderSizes.header = header;
		setHeights(prev => (prev.header === header ? prev : { ...prev, header }));
		hideIfReady();
	}, [hideIfReady]);

	const onLayout = useCallback((event: LayoutChangeEvent) => {
		const viewport = Math.ceil(event.nativeEvent.layout.height);
		sizesRef.current.viewport = viewport;
		setHeights(prev => (prev.viewport === viewport ? prev : { ...prev, viewport }));
		hideIfReady();
	}, [hideIfReady]);

	const onContentSizeChange = useCallback((_width: number, height: number) => {
		sizesRef.current.content = height;
		hideIfReady();
	}, [hideIfReady]);

	// The user is already scrolling: do not move the list under the finger
	const onScrollBeginDrag = useCallback(() => {
		pendingRef.current = false;
	}, []);

	const contentMinHeight = heights.viewport + heights.header;

	/**
	 * True while the minimum height fills up a list that is too short. The list then keeps its size
	 * when items are added, so it does not call `onEndReached` again by itself.
	 */
	const isContentFilledUp = useCallback(() => {
		const { content } = sizesRef.current;
		return content > 0 && content <= contentMinHeight + 1;
	}, [contentMinHeight]);

	// Only read when the list mounts, a later change would move the list
	const contentOffset = useMemo(() => ({ x: 0, y: HiddenListHeaderSizes.header }), [resetKey]);

	return {
		hideHeader,
		resetHeader,
		onHeaderLayout,
		/** Keeps short lists long enough to be scrolled below the header. */
		contentMinHeight,
		isContentFilledUp,
		listProps: { onLayout, onContentSizeChange, onScrollBeginDrag, contentOffset },
	};
}
