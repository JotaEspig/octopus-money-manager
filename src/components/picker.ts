'use client'

/**
 * Google Picker: o seletor de arquivos do próprio Google. É por ele que o app
 * ganha acesso a uma planilha que não criou — com `drive.file`, escolher no
 * Picker é o que concede a permissão àquele arquivo.
 *
 * O Picker precisa de um access token (pedido ao servidor na hora, vale ~1 h),
 * da chave de API pública e do número do projeto (`appId`) do Google Cloud.
 */

interface PickerConfig {
  apiKey: string
  appId: string
}

/* Tipos mínimos do que usamos de `google.picker`. */
interface PickerResponse {
  action: string
  docs?: { id: string; name?: string }[]
}
interface PickerNamespace {
  Action: { PICKED: string; CANCEL: string }
  ViewId: { SPREADSHEETS: string }
  DocsView: new (viewId: string) => { setIncludeFolders(v: boolean): unknown; setMode(mode: string): unknown }
  DocsViewMode: { LIST: string }
  PickerBuilder: new () => PickerBuilder
}
interface PickerBuilder {
  addView(view: unknown): PickerBuilder
  setOAuthToken(token: string): PickerBuilder
  setDeveloperKey(key: string): PickerBuilder
  setAppId(id: string): PickerBuilder
  setLocale(locale: string): PickerBuilder
  setTitle(title: string): PickerBuilder
  setCallback(cb: (r: PickerResponse) => void): PickerBuilder
  build(): { setVisible(v: boolean): void }
}
type GapiWindow = Window & {
  gapi?: { load(name: string, cb: () => void): void }
  google?: { picker?: PickerNamespace }
}

let loading: Promise<PickerNamespace> | null = null

function loadPicker(): Promise<PickerNamespace> {
  loading ??= new Promise((resolve, reject) => {
    const w = window as GapiWindow
    const ready = () => w.gapi!.load('picker', () => (w.google?.picker ? resolve(w.google.picker) : reject(new Error('O Google Picker não carregou.'))))
    if (w.gapi) return ready()
    const script = document.createElement('script')
    script.src = 'https://apis.google.com/js/api.js'
    script.async = true
    script.onload = ready
    script.onerror = () => {
      loading = null
      reject(new Error('Não consegui carregar o seletor do Google. Confira a conexão.'))
    }
    document.head.appendChild(script)
  })
  return loading
}

/** Abre o seletor de planilhas. Resolve com o ID escolhido, ou `null` se cancelar. */
export async function pickSpreadsheet(config: PickerConfig, accessToken: string): Promise<{ id: string; name: string } | null> {
  const picker = await loadPicker()
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.SPREADSHEETS)
    view.setIncludeFolders(true)
    view.setMode(picker.DocsViewMode.LIST)
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setDeveloperKey(config.apiKey)
      .setAppId(config.appId)
      .setLocale('pt-BR')
      .setTitle('Escolha a planilha do Money Manager')
      .setCallback((r) => {
        if (r.action === picker.Action.PICKED && r.docs?.[0]) resolve({ id: r.docs[0].id, name: r.docs[0].name ?? r.docs[0].id })
        else if (r.action === picker.Action.CANCEL) resolve(null)
      })
      .build()
      .setVisible(true)
  })
}
