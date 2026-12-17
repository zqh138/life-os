import { backup, DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

type Kind = 'daily' | 'weekly' | 'manual' | 'safety'
export interface BackupItem { id: string; kind: Kind; createdAt: number; bytes: number }
export interface RestorePreview {
  token: string; id: string; expiresAt: number
  backupCounts: Record<string, number>; currentCounts: Record<string, number>
  warnings?: string[]
}
const ID = /^(daily|weekly|manual|safety)-\d{4}-\d{2}-\d{2}(?:-[a-f0-9-]{36})?\.sqlite$/
const quote = (s: string) => `"${s.replaceAll('"', '""')}"`
const dateKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
function schema(db: DatabaseSync): { name: string; sql: string }[] {
  // 经历库有独立的含原文件 ZIP 备份。旧的主库快照只恢复原模块，不回滚经历或删除账本。
  return db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'experience_%' ORDER BY name").all() as {name:string;sql:string}[]
}
function counts(db: DatabaseSync): Record<string, number> {
  return Object.fromEntries(schema(db).map(({name}) => [name, Number(db.prepare(`SELECT count(*) AS n FROM ${quote(name)}`).get()!.n)]))
}
function fingerprint(db: DatabaseSync): string {
  return digest(JSON.stringify(schema(db).map(({name,sql}) => ({name,sql,rows:db.prepare(`SELECT * FROM ${quote(name)} ORDER BY rowid`).all()})), (_,v) => typeof v==='bigint' ? String(v) : v))
}

/** 文件均来自本机在线备份。恢复使用同结构表的单次事务，不替换正在使用的DB文件。 */
export class BackupStore {
  db: DatabaseSync
  directory: string
  busy = false
  lastError = ''
  private previews = new Map<string, RestorePreview & {fileHash:string; currentHash:string}>()

  constructor(db: DatabaseSync, directory: string) {
    this.db = db
    this.directory = directory
    mkdirSync(directory, {recursive:true, mode:0o700})
    chmodSync(directory, 0o700)
  }

  list(): BackupItem[] {
    return readdirSync(this.directory).filter((id) => ID.test(id)).flatMap((id) => {
      const path = join(this.directory,id)
      if (!lstatSync(path).isFile()) return []
      const s = statSync(path)
      return [{id, kind:id.split('-')[0] as Kind, createdAt:s.mtimeMs, bytes:s.size}]
    }).sort((a,b) => b.createdAt-a.createdAt)
  }

  private resolve(id: string) {
    if (!ID.test(id)) throw new Error('备份编号无效')
    const path = join(this.directory,id)
    if (!existsSync(path) || !lstatSync(path).isFile()) throw new Error('备份不存在或不是普通文件')
    return path
  }

  private inspect(id: string) {
    const path = this.resolve(id)
    const source = new DatabaseSync(path, {readOnly:true})
    try {
      const check = source.prepare('PRAGMA integrity_check').all()
      if (check.length!==1 || check[0]!.integrity_check!=='ok') throw new Error('备份完整性检查失败')
      const sourceSchema=schema(source), currentSchema=schema(this.db)
      const legacySteward=!sourceSchema.some(t=>t.name.startsWith('steward_')) && currentSchema.some(t=>t.name.startsWith('steward_'))
      const expected=legacySteward ? currentSchema.filter(t=>!t.name.startsWith('steward_')) : currentSchema
      if (JSON.stringify(sourceSchema)!==JSON.stringify(expected)) throw new Error('备份结构与当前版本不兼容，不能直接恢复')
      if (source.prepare('PRAGMA foreign_key_check').all().length) throw new Error('备份存在无效关联')
      const backupCounts=counts(source)
      if (legacySteward) for (const t of currentSchema.filter(t=>t.name.startsWith('steward_'))) backupCounts[t.name]=0
      return {path, counts:backupCounts, tables:sourceSchema.map(t=>t.name), warnings:legacySteward ? ['此备份早于 AI 管家功能。恢复会清空现有管家授权、档案与运行记录，避免误关联到旧项目；恢复前会保留安全副本。'] : [], fileHash:digest(readFileSync(path))}
    } finally { source.close() }
  }

  private async capture(kind: Kind, date = new Date()): Promise<BackupItem> {
    const id = `${kind}-${dateKey(date)}${kind==='manual' || kind==='safety' ? `-${randomUUID()}` : ''}.sqlite`
    const path = join(this.directory,id)
    const temp = `${path}.${randomUUID()}.tmp`
    const deadline = Date.now()+30_000
    try {
      await backup(this.db,temp,{rate:100,progress:() => {
        if (Date.now()>deadline) throw new Error('备份超时，请减少并发写入后重试')
      }})
      const check = new DatabaseSync(temp,{readOnly:true})
      try {
        if (check.prepare('PRAGMA integrity_check').get()!.integrity_check!=='ok') throw new Error('新备份校验失败')
      } finally { check.close() }
      chmodSync(temp,0o600)
      renameSync(temp,path)
      this.lastError = ''
      return {id,kind,createdAt:statSync(path).mtimeMs,bytes:statSync(path).size}
    } finally { if (existsSync(temp)) unlinkSync(temp) }
  }

  async create(kind: Kind = 'manual'): Promise<BackupItem> {
    if (this.busy) throw new Error('正在备份或恢复，请稍后重试')
    this.busy=true
    try { return await this.capture(kind) }
    catch (e) { this.lastError=e instanceof Error ? e.message : String(e); throw e }
    finally { this.busy=false }
  }

  async auto(date = new Date()): Promise<void> {
    if (this.busy) return
    this.busy=true
    try {
      const monday = new Date(date)
      monday.setDate(date.getDate()-((date.getDay()+6)%7))
      for (const [kind,bucket] of [['daily',date],['weekly',monday]] as const) {
        const id=`${kind}-${dateKey(bucket)}.sqlite`
        const path=join(this.directory,id)
        if (existsSync(path)) {
          try { this.inspect(id) } catch {
            // 升级/损坏的旧副本先隔离保留，不覆盖、不删除；再生成当前结构可恢复的副本。
            const legacy=join(this.directory,'legacy')
            mkdirSync(legacy,{recursive:true,mode:0o700})
            renameSync(this.resolve(id),join(legacy,`${id}.${randomUUID()}`))
          }
        }
        if (!existsSync(path)) await this.capture(kind,bucket)
      }
      // 仅清理明确属于此功能的日/周备份；手动和恢复前副本永不自动删除。
      for (const [kind,keep] of [['daily',7],['weekly',4]] as const) {
        const older = this.list().filter((i)=>i.kind===kind).sort((a,b)=>b.id.localeCompare(a.id)).slice(keep)
        for (const i of older) unlinkSync(this.resolve(i.id))
      }
    } catch (e) { this.lastError=e instanceof Error ? e.message : String(e); throw e }
    finally { this.busy=false }
  }

  preview(id: string): RestorePreview {
    if (this.busy) throw new Error('正在备份或恢复，请稍后重试')
    const result = this.inspect(id)
    for (const [token, p] of this.previews) if (p.expiresAt<Date.now()) this.previews.delete(token)
    const p = {token:randomUUID(),id,expiresAt:Date.now()+600_000,backupCounts:result.counts,currentCounts:counts(this.db),fileHash:result.fileHash,currentHash:fingerprint(this.db)}
    this.previews.set(p.token,p)
    return {token:p.token,id:p.id,expiresAt:p.expiresAt,backupCounts:p.backupCounts,currentCounts:p.currentCounts,warnings:result.warnings}
  }

  async restore(token: string, confirmed: boolean): Promise<{safetyBackupId:string}> {
    if (confirmed!==true) throw new Error('请明确确认覆盖当前记录')
    if (this.busy) throw new Error('正在备份或恢复，请稍后重试')
    const p = this.previews.get(token)
    if (!p || p.expiresAt<Date.now()) throw new Error('恢复预览已过期，请重新预览')
    const source = this.inspect(p.id)
    if (source.fileHash!==p.fileHash || fingerprint(this.db)!==p.currentHash) throw new Error('预览后数据发生变化，请重新预览确认')
    this.previews.delete(token)
    this.busy=true
    try {
      const safety = await this.capture('safety')
      if (fingerprint(this.db)!==p.currentHash || digest(readFileSync(source.path))!==p.fileHash) throw new Error('恢复前数据发生变化，请重新预览')
      this.db.prepare('ATTACH DATABASE ? AS restore_source').run(source.path)
      const fk = Number(this.db.prepare('PRAGMA foreign_keys').get()!.foreign_keys)
      this.db.exec('PRAGMA foreign_keys=OFF')
      let transaction=false
      try {
        this.db.exec('BEGIN IMMEDIATE')
        transaction=true
        for (const {name} of schema(this.db)) {
          this.db.exec(`DELETE FROM ${quote(name)}`)
          if (source.tables.includes(name)) this.db.exec(`INSERT INTO ${quote(name)} SELECT * FROM restore_source.${quote(name)}`)
        }
        if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='sqlite_sequence'").get()) {
          this.db.exec('DELETE FROM sqlite_sequence; INSERT INTO sqlite_sequence SELECT * FROM restore_source.sqlite_sequence')
        }
        if (this.db.prepare('PRAGMA foreign_key_check').all().length) throw new Error('恢复关联校验失败，已撤销')
        this.db.exec('COMMIT')
        transaction=false
      } catch (e) {
        if (transaction) this.db.exec('ROLLBACK')
        throw e
      } finally {
        this.db.exec(`PRAGMA foreign_keys=${fk}; DETACH DATABASE restore_source`)
      }
      this.previews.clear()
      return {safetyBackupId:safety.id}
    } finally { this.busy=false }
  }
}
