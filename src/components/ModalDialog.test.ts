import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import ModalDialog from './ModalDialog.vue'

enableAutoUnmount(afterEach)

describe('ModalDialog', () => {
  it('keeps a click outside the modal from closing it when the cancel event is prevented', async () => {
    const wrapper = mount(ModalDialog, {
      attrs: { onCancel: (event: Event) => event.preventDefault() },
      attachTo: document.body,
    })

    await wrapper.get('.modal-backdrop').trigger('click')

    expect(wrapper.get<HTMLDialogElement>('dialog').element.open).toBe(true)
  })
})
