import type { UiStyle } from '@/stores/app'

let editorialPreloadPromise: Promise<unknown> | null = null
let observatoryPreloadPromise: Promise<unknown> | null = null

export function preloadShell(style: UiStyle): Promise<unknown> {
  if (style === 'editorial') {
    editorialPreloadPromise ??= Promise.all([
      import('@/shells/editorial/EditorialHeader.vue'),
      import('@/shells/editorial/EditorialHomeView.vue'),
      import('@/shells/editorial/EditorialInstanceDetail.vue'),
      import('@/shells/editorial/EditorialFooter.vue'),
      import('@/shells/editorial/EditorialNodeCard.vue'),
      import('@/shells/editorial/EditorialNodeList.vue'),
    ]).catch((error) => {
      editorialPreloadPromise = null
      throw error
    })
    return editorialPreloadPromise
  }

  observatoryPreloadPromise ??= Promise.all([
    import('@/components/Header.vue'),
    import('@/components/Footer.vue'),
    import('@/components/Background.vue'),
    import('@/components/NodeGeneralCards.vue'),
    import('@/components/NodeCard.vue'),
    import('@/components/NodeList.vue'),
  ]).catch((error) => {
    observatoryPreloadPromise = null
    throw error
  })
  return observatoryPreloadPromise
}
