export const departments = ['客户服务部', '网络维护部', '公众客户部', '政企客户部', '装维服务部']
export const jobs = ['客服', '网络运维', '营业厅', '客户经理', '装维']
export function seedUsers(db, hash) {
  const add = (id, name, role, dept, job) =>
    db
      .prepare('INSERT INTO users(id,name,role,dept,job,hash) VALUES(?,?,?,?,?,?)')
      .run(id, name, role, dept, job, hash)
  const names = [
    '林夏',
    '景明',
    '陈曦',
    '周遥',
    '张和',
    '林青',
    '许冉',
    '赵露',
    '何澄',
    '王悦',
    '郑帆',
    '刘旻',
  ]
  departments.forEach((dept, i) => {
    for (let n = 0; n < 12; n++)
      add(
        'e' + String(i * 12 + n + 1).padStart(2, '0'),
        names[n] + (i ? String(i + 1) : ''),
        'employee',
        dept,
        jobs[i],
      )
    add('l0' + (i + 1), ['徐岚', '杨毅', '郝宁', '宋明', '夏晓'][i], 'leader', dept, '单位正职')
  })
  for (const i of [1, 2]) {
    add('u0' + i, i === 1 ? '沈禾' : '张云', 'union', '公司工会', '工会管理员')
    add('c0' + i, i === 1 ? '顾安' : '温宁', 'care', '关爱中心', '关爱专员')
  }
}
